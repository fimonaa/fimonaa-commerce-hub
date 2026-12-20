import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DataSource } from "typeorm";

import type { CreateInventoryAdjustmentDto } from "./dto/create-inventory-adjustment.dto";
import {
  ListInventoryQueryDto,
  type InventoryStockStatus,
} from "./dto/list-inventory-query.dto";

import type {
  InventoryAdjustmentResponse,
  InventoryItem,
  InventoryItemStatus,
  InventoryListResponse,
} from "./types/inventory.types";

/**
 * Database representation of a recorded manual adjustment.
 *
 * Movement identifiers are returned as strings because PostgreSQL
 * BIGINT values may exceed JavaScript's safe integer range.
 */
interface InventoryAdjustmentMovementRow {
  movementId: string;
  sku: string;
  movementType: string;
  quantityDelta: number;
  quantityAfter: number;
  reason: string;
  notes: string;
  performedByUserId: string;
  idempotencyKey: string;
  createdAt: Date;
}

@Injectable()
export class InventoryService {
  constructor(private readonly dataSource: DataSource) {}

  async listInventory(
    businessId: string,
    query: ListInventoryQueryDto,
  ): Promise<InventoryListResponse> {
    const { search, stockStatus = "all", page = 1, limit = 25 } = query;

    // Share the WHERE clause between the count and result queries
    // so both queries apply exactly the same filters.
    // Every inventory query must be restricted to one business.
    // Bind the business UUID as the first SQL parameter.
    const conditions: string[] = ["business_id = $1"];
    const parameters: unknown[] = [businessId];

    if (search?.trim()) {
      // Bind the search term separately to prevent SQL injection.
      parameters.push(`%${search.trim()}%`);

      // Search both SKU and product name without case sensitivity.
      conditions.push(
        `(sku ILIKE $${parameters.length}
          OR product_name ILIKE $${parameters.length})`,
      );
    }

    // Only predefined stock conditions are added to the SQL.
    this.addStockStatusFilter(stockStatus, conditions);

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    // Count matching records without loading all inventory rows.
    const countRows: Array<{ totalItems: number }> =
      await this.dataSource.query(
        `
          SELECT COUNT(*)::int AS "totalItems"
          FROM inventory_skus
          ${whereClause}
        `,
        parameters,
      );

    const totalItems = countRows[0]?.totalItems ?? 0;

    // Sort by SKU for deterministic pagination.
    const offset = (page - 1) * limit;

    // Append pagination parameters after the search parameters.
    const dataParameters = [...parameters, limit, offset];

    const rows: Array<{
      id: string;
      sku: string;
      productName: string;
      initialStock: number | null;
      availableStock: number;
      stockStatus: InventoryItemStatus;
      sourceSheet: string;
      sourceRow: number;
      updatedAt: Date;
    }> = await this.dataSource.query(
      `
        SELECT
          id,
          sku,
          product_name AS "productName",
          initial_stock AS "initialStock",
          available_stock AS "availableStock",
          CASE
            WHEN available_stock = 0 THEN 'out_of_stock'
            WHEN available_stock BETWEEN 1 AND 5 THEN 'low_stock'
            ELSE 'in_stock'
          END AS "stockStatus",
          source_sheet AS "sourceSheet",
          source_row AS "sourceRow",
          updated_at AS "updatedAt"
        FROM inventory_skus
        ${whereClause}
        ORDER BY sku ASC
        LIMIT $${parameters.length + 1}
        OFFSET $${parameters.length + 2}
      `,
      dataParameters,
    );

    // Normalize numeric fields at the API boundary while preserving
    // NULL for initialStock when no opening quantity was recorded.
    const data: InventoryItem[] = rows.map((row) => ({
      ...row,
      initialStock: row.initialStock === null ? null : Number(row.initialStock),
      availableStock: Number(row.availableStock),
      sourceRow: Number(row.sourceRow),
    }));

    return {
      data,
      meta: {
        page,
        limit,
        totalItems,
        totalPages: Math.ceil(totalItems / limit),
      },
    };
  }

  /**
   * Applies a manual stock adjustment and records its audit movement
   * within a single database transaction.
   *
   * Business and user identifiers must originate from the
   * authenticated request context.
   */
  async createAdjustment(
    businessId: string,
    userId: string,
    inventoryId: string,
    dto: CreateInventoryAdjustmentDto,
  ): Promise<InventoryAdjustmentResponse> {
    const { quantityDelta, reason } = dto;

    // Normalize optional notes and UUID casing for consistent
    // comparisons when an adjustment request is retried.
    const notes = dto.notes ?? "";
    const idempotencyKey = dto.idempotencyKey.toLowerCase();

    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      /**
       * Serialize requests sharing the same business and idempotency key.
       *
       * Inventory row locking alone cannot prevent concurrent requests
       * from reusing the same key against different inventory records.
       *
       * The advisory lock is automatically released when the
       * transaction commits or rolls back.
       */
      await manager.query(
        `
          SELECT pg_advisory_xact_lock(
            hashtextextended(
              'inventory-adjustment:' ||
              $1::uuid::text || ':' ||
              $2::uuid::text,
              0
            )
          )
        `,
        [businessId, idempotencyKey],
      );

      /**
       * Lock the tenant-scoped inventory record before reading its stock.
       *
       * Concurrent adjustments against the same inventory record
       * must wait until the current transaction finishes.
       */
      const inventoryRows: Array<{
        id: string;
        sku: string;
        availableStock: number;
      }> = await manager.query(
        `
          SELECT
            id,
            sku,
            available_stock AS "availableStock"
          FROM inventory_skus
          WHERE business_id = $1
            AND id = $2
          FOR UPDATE
        `,
        [businessId, inventoryId],
      );

      const inventory = inventoryRows[0];

      if (!inventory) {
        throw new NotFoundException("Inventory record not found.");
      }

      /**
       * Check for a previously recorded request before calculating
       * new stock quantities.
       *
       * A retry must return the original movement even if inventory
       * has changed since that movement was recorded.
       */
      const existingMovements: InventoryAdjustmentMovementRow[] =
        await manager.query(
          `
            SELECT
              id::text AS "movementId",
              sku,
              movement_type AS "movementType",
              quantity_delta AS "quantityDelta",
              quantity_after AS "quantityAfter",
              reason,
              notes,
              performed_by_user_id AS "performedByUserId",
              idempotency_key AS "idempotencyKey",
              created_at AS "createdAt"
            FROM inventory_movements
            WHERE business_id = $1
              AND idempotency_key = $2
          `,
          [businessId, idempotencyKey],
        );

      const existingMovement = existingMovements[0];

      if (existingMovement) {
        const isIdenticalRequest =
          existingMovement.movementType === "MANUAL_ADJUSTMENT" &&
          existingMovement.sku === inventory.sku &&
          existingMovement.quantityDelta === quantityDelta &&
          existingMovement.reason === reason &&
          existingMovement.notes === notes &&
          existingMovement.performedByUserId === userId.toLowerCase();

        if (!isIdenticalRequest) {
          throw new ConflictException(
            "Idempotency key has already been used for a different operation.",
          );
        }

        return this.toAdjustmentResponse(inventory.id, existingMovement);
      }

      const quantityBefore = Number(inventory.availableStock);
      const quantityAfter = quantityBefore + quantityDelta;

      // Protect the stock calculation independently of DTO validation.
      if (
        !Number.isInteger(quantityDelta) ||
        quantityDelta === 0 ||
        quantityDelta < -2147483648 ||
        quantityDelta > 2147483647
      ) {
        throw new BadRequestException(
          "Adjustment quantity must be a nonzero integer within the supported range.",
        );
      }

      if (quantityAfter < 0) {
        throw new BadRequestException(
          "Adjustment would result in negative available stock.",
        );
      }

      if (quantityAfter > 2147483647) {
        throw new BadRequestException(
          "Adjustment would exceed the maximum supported stock quantity.",
        );
      }

      /**
       * Update operational stock without changing the historical
       * opening balance or the business-defined SKU.
       */
      await manager.query(
        `
          UPDATE inventory_skus
          SET
            available_stock = $1,
            updated_at = NOW()
          WHERE business_id = $2
            AND id = $3
        `,
        [quantityAfter, businessId, inventory.id],
      );

      /**
       * Record the movement within the same transaction.
       *
       * If this insert fails, the preceding stock update is
       * automatically rolled back.
       */
      const movements: InventoryAdjustmentMovementRow[] = await manager.query(
        `
            INSERT INTO inventory_movements (
              business_id,
              sku,
              movement_type,
              quantity_delta,
              quantity_after,
              reference,
              notes,
              performed_by_user_id,
              idempotency_key,
              reason
            )
            VALUES (
              $1,
              $2,
              'MANUAL_ADJUSTMENT',
              $3,
              $4,
              $5,
              $6,
              $7,
              $8,
              $9
            )
            RETURNING
              id::text AS "movementId",
              sku,
              movement_type AS "movementType",
              quantity_delta AS "quantityDelta",
              quantity_after AS "quantityAfter",
              reason,
              notes,
              performed_by_user_id AS "performedByUserId",
              idempotency_key AS "idempotencyKey",
              created_at AS "createdAt"
          `,
        [
          businessId,
          inventory.sku,
          quantityDelta,
          quantityAfter,
          `ADJ-${idempotencyKey}`,
          notes,
          userId,
          idempotencyKey,
          reason,
        ],
      );

      return this.toAdjustmentResponse(inventory.id, movements[0]);
    });
  }

  /**
   * Maps a persisted movement into the public adjustment response.
   *
   * Both newly created movements and idempotent retries use the
   * same mapping to preserve a consistent response contract.
   */
  private toAdjustmentResponse(
    inventoryId: string,
    movement: InventoryAdjustmentMovementRow,
  ): InventoryAdjustmentResponse {
    const quantityDelta = Number(movement.quantityDelta);
    const quantityAfter = Number(movement.quantityAfter);

    return {
      inventoryId,
      movementId: movement.movementId,
      sku: movement.sku,
      movementType: "MANUAL_ADJUSTMENT",
      quantityBefore: quantityAfter - quantityDelta,
      quantityDelta,
      quantityAfter,
      reason: movement.reason,
      notes: movement.notes,
      performedByUserId: movement.performedByUserId,
      idempotencyKey: movement.idempotencyKey,
      createdAt: movement.createdAt,
    };
  }

  // Keep stock thresholds consistent with the dashboard:
  // zero is out of stock, 1-5 is low stock, and 6+ is in stock.
  private addStockStatusFilter(
    stockStatus: InventoryStockStatus,
    conditions: string[],
  ): void {
    switch (stockStatus) {
      case "in_stock":
        conditions.push("available_stock > 5");
        break;

      case "low_stock":
        conditions.push("available_stock BETWEEN 1 AND 5");
        break;

      case "out_of_stock":
        conditions.push("available_stock = 0");
        break;

      case "all":
        // No stock filter is needed when all statuses are requested.
        break;
    }
  }
}
