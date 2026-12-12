import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DataSource } from "typeorm";
import { ListProductsQueryDto } from "./dto/list-products-query.dto";
import type {
  CatalogProduct,
  ProductListResponse,
} from "./types/catalog.types";

import type { ProductVariant } from "./entities/product-variant.entity";
import type { Product } from "./entities/product.entity";

import { CreateProductVariantDto } from "./dto/create-product-variant.dto";
import { CreateProductDto } from "./dto/create-product.dto";
import { UpdateProductDto } from "./dto/update-product.dto";
import { UpdateProductVariantDto } from "./dto/update-product-variant.dto";

@Injectable()
export class CatalogService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Creates a draft product within the authenticated business.
   *
   * Product creation does not create inventory records or change
   * stock quantities. Variant SKUs are managed separately.
   */
  async createProduct(
    businessId: string,
    dto: CreateProductDto,
  ): Promise<Product> {
    try {
      const rows: Product[] = await this.dataSource.query(
        `
      INSERT INTO products (
        business_id,
        product_code,
        name,
        category,
        description,
        status
      )
      VALUES ($1, $2, $3, $4, $5, 'draft')
      RETURNING
        id,
        business_id AS "businessId",
        product_code AS "productCode",
        name,
        category,
        description,
        status,
        created_at AS "createdAt",
        updated_at AS "updatedAt"
      `,
        [
          businessId,
          dto.productCode ?? null,
          dto.name,
          dto.category ?? null,
          dto.description ?? null,
        ],
      );

      return rows[0];
    } catch (error: unknown) {
      // PostgreSQL 23505 indicates a unique constraint violation.
      // The database enforces product-code uniqueness per business.
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
      ) {
        throw new ConflictException(
          "A product with this code already exists in this business",
        );
      }

      throw error;
    }
  }

  /**
   * Updates an existing product within the authenticated business.
   *
   * Only explicitly supplied fields are updated. Optional fields can
   * be cleared using null, while omitted fields retain their values.
   *
   * This operation does not modify variants, SKUs or inventory quantities.
   */
  async updateProduct(
    businessId: string,
    productId: string,
    dto: UpdateProductDto,
  ): Promise<Product> {
    const updates: string[] = [];
    const parameters: unknown[] = [businessId, productId];

    // Map API field names to their corresponding database columns.
    const fields: Array<{
      key: keyof UpdateProductDto;
      column: string;
    }> = [
      { key: "name", column: "name" },
      { key: "productCode", column: "product_code" },
      { key: "category", column: "category" },
      { key: "description", column: "description" },
      { key: "status", column: "status" },
    ];

    for (const { key, column } of fields) {
      if (dto[key] !== undefined) {
        parameters.push(dto[key]);
        updates.push(`${column} = $${parameters.length}`);
      }
    }

    // Reject requests that do not contain any supported changes.
    if (updates.length === 0) {
      throw new BadRequestException(
        "At least one product field must be provided",
      );
    }

    try {
      // PostgreSQL UPDATE ... RETURNING produces updated rows and an affected-row count.
      const [products]: [Product[], number] = await this.dataSource.query(
        `
          UPDATE products
          SET
            ${updates.join(", ")},
            updated_at = NOW()
          WHERE business_id = $1
            AND id = $2
          RETURNING
            id,
            business_id AS "businessId",
            product_code AS "productCode",
            name,
            category,
            description,
            status,
            created_at AS "createdAt",
            updated_at AS "updatedAt"
        `,
        parameters,
      );

      if (products.length === 0) {
        throw new NotFoundException("Product not found in this business");
      }

      return products[0];
    } catch (error: unknown) {
      // PostgreSQL enforces product-code uniqueness within each business.
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
      ) {
        throw new ConflictException(
          "A product with this code already exists in this business",
        );
      }

      throw error;
    }
  }

  /**
   * Creates a variant for a product owned by the authenticated business.
   *
   * The product lookup and variant insertion share a transaction to ensure
   * that product ownership is checked consistently during creation.
   *
   * Inventory records and stock quantities are never modified here.
   */
  async createProductVariant(
    businessId: string,
    productId: string,
    dto: CreateProductVariantDto,
  ): Promise<ProductVariant> {
    return this.dataSource.transaction(async (manager) => {
      // Verify that the parent product belongs to the current business.
      const products: Array<{ id: string }> = await manager.query(
        `
      SELECT id
      FROM products
      WHERE id = $1
        AND business_id = $2
      FOR KEY SHARE
      `,
        [productId, businessId],
      );

      if (products.length === 0) {
        throw new NotFoundException("Product not found in this business");
      }

      try {
        // SKU uniqueness is enforced by PostgreSQL within each business.
        const variants: ProductVariant[] = await manager.query(
          `
        INSERT INTO product_variants (
          business_id,
          product_id,
          sku,
          attributes,
          barcode,
          status
        )
        VALUES ($1, $2, $3, $4::jsonb, $5, 'active')
        RETURNING
          id,
          business_id AS "businessId",
          product_id AS "productId",
          sku,
          attributes,
          barcode,
          status,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        `,
          [
            businessId,
            productId,
            dto.sku,
            JSON.stringify(dto.attributes ?? {}),
            dto.barcode ?? null,
          ],
        );

        return variants[0];
      } catch (error: unknown) {
        // PostgreSQL 23505 identifies a duplicate SKU within the business.
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "23505"
        ) {
          throw new ConflictException(
            "A variant with this SKU already exists in this business",
          );
        }

        throw error;
      }
    });
  }

  /**
   * Updates a variant within the authenticated business.
   *
   * Only supplied fields are changed. PostgreSQL safeguards prevent
   * SKU changes that would invalidate existing inventory links.
   * Inventory quantities and ownership are never modified.
   */
  async updateProductVariant(
    businessId: string,
    variantId: string,
    dto: UpdateProductVariantDto,
  ): Promise<ProductVariant> {
    const updates: string[] = [];
    const parameters: unknown[] = [businessId, variantId];

    // Use an explicit column allowlist to prevent arbitrary SQL updates.
    const fields: Array<{
      key: keyof UpdateProductVariantDto;
      column: string;
    }> = [
      { key: "sku", column: "sku" },
      { key: "attributes", column: "attributes" },
      { key: "barcode", column: "barcode" },
      { key: "status", column: "status" },
    ];

    for (const { key, column } of fields) {
      if (dto[key] === undefined) {
        continue;
      }

      if (key === "attributes") {
        parameters.push(JSON.stringify(dto.attributes));
        updates.push(`attributes = $${parameters.length}::jsonb`);
      } else {
        parameters.push(dto[key]);
        updates.push(`${column} = $${parameters.length}`);
      }
    }

    if (updates.length === 0) {
      throw new BadRequestException(
        "At least one variant field must be provided",
      );
    }

    try {
      // The tenant-scoped WHERE clause prevents cross-business updates.
      // UPDATE ... RETURNING yields rows and an affected-row count in TypeORM.
      const [variants]: [ProductVariant[], number] =
        await this.dataSource.query(
          `
            UPDATE product_variants
            SET
              ${updates.join(", ")},
              updated_at = NOW()
            WHERE business_id = $1
              AND id = $2
            RETURNING
              id,
              business_id AS "businessId",
              product_id AS "productId",
              sku,
              attributes,
              barcode,
              status,
              created_at AS "createdAt",
              updated_at AS "updatedAt"
          `,
          parameters,
        );

      if (variants.length === 0) {
        throw new NotFoundException(
          "Product variant not found in this business",
        );
      }

      return variants[0];
    } catch (error: unknown) {
      if (typeof error === "object" && error !== null && "code" in error) {
        if (error.code === "23505") {
          throw new ConflictException(
            "A variant with this SKU already exists in this business",
          );
        }

        // Existing database triggers reject SKU changes that would
        // invalidate a linked inventory record.
        if (error.code === "23514") {
          throw new ConflictException(
            "Cannot change the SKU of a variant linked to inventory",
          );
        }
      }

      throw error;
    }
  }

  /**
   * Links an existing catalogue variant to its inventory record.
   *
   * Both records must belong to the authenticated business and share
   * the same SKU. The transaction locks both records to prevent their
   * identifiers from changing while the relationship is established.
   *
   * This operation never creates inventory or modifies stock quantities.
   */
  async linkVariantToInventory(
    businessId: string,
    variantId: string,
  ): Promise<{
    businessId: string;
    variantId: string;
    inventorySkuId: string;
    createdAt: Date;
  }> {
    return this.dataSource.transaction(async (manager) => {
      // Lock the variant while checking its business ownership and SKU.
      const variants: Array<{ id: string; sku: string }> = await manager.query(
        `
          SELECT id, sku
          FROM product_variants
          WHERE id = $1 AND business_id = $2
          FOR UPDATE
        `,
        [variantId, businessId],
      );

      if (variants.length === 0) {
        throw new NotFoundException(
          "Product variant not found in this business",
        );
      }

      const variant = variants[0];

      // Find the existing inventory record using the exact tenant and SKU.
      const inventoryRows: Array<{ id: string; sku: string }> =
        await manager.query(
          `
          SELECT id, sku
          FROM inventory_skus
          WHERE business_id = $1 AND sku = $2
          FOR UPDATE
        `,
          [businessId, variant.sku],
        );

      if (inventoryRows.length === 0) {
        throw new NotFoundException(
          "Matching inventory SKU not found in this business",
        );
      }

      const inventory = inventoryRows[0];

      // Return the existing relationship when the same records
      // are already linked. This makes repeated requests idempotent.
      const existingLinks: Array<{
        businessId: string;
        variantId: string;
        inventorySkuId: string;
        createdAt: Date;
      }> = await manager.query(
        `
        SELECT
          business_id AS "businessId",
          variant_id AS "variantId",
          inventory_sku_id AS "inventorySkuId",
          created_at AS "createdAt"
        FROM catalog_inventory_links
        WHERE business_id = $1
          AND (
            variant_id = $2
            OR inventory_sku_id = $3
          )
        FOR UPDATE
      `,
        [businessId, variantId, inventory.id],
      );

      if (existingLinks.length > 0) {
        const existing = existingLinks.find(
          (link) =>
            link.variantId === variantId &&
            link.inventorySkuId === inventory.id,
        );

        if (existing && existingLinks.length === 1) {
          return existing;
        }

        throw new ConflictException(
          "Variant or inventory SKU is already linked to another record",
        );
      }

      // Create only the relationship. Inventory quantities remain untouched.
      const links: Array<{
        businessId: string;
        variantId: string;
        inventorySkuId: string;
        createdAt: Date;
      }> = await manager.query(
        `
        INSERT INTO catalog_inventory_links (
          business_id,
          variant_id,
          inventory_sku_id
        )
        VALUES ($1, $2, $3)
        RETURNING
          business_id AS "businessId",
          variant_id AS "variantId",
          inventory_sku_id AS "inventorySkuId",
          created_at AS "createdAt"
      `,
        [businessId, variantId, inventory.id],
      );

      return links[0];
    });
  }

  /**
   * Returns products belonging to the authenticated business.
   *
   * Search, status filtering and pagination are applied at the
   * database level. The business ID must come from the verified
   * authentication context, never from client query parameters.
   */
  async listProducts(
    businessId: string,
    query: ListProductsQueryDto,
  ): Promise<ProductListResponse> {
    const { search, status = "all", page = 1, limit = 25 } = query;

    // Always scope catalogue queries to the authenticated business.
    const conditions: string[] = ["p.business_id = $1"];
    const parameters: unknown[] = [businessId];

    if (search?.trim()) {
      parameters.push(`%${search.trim()}%`);

      // Search product names and optional product codes.
      conditions.push(
        `(p.name ILIKE $${parameters.length}
          OR p.product_code ILIKE $${parameters.length})`,
      );
    }

    if (status !== "all") {
      parameters.push(status);
      conditions.push(`p.status = $${parameters.length}`);
    }

    // Reuse identical filters for counting and fetching products.
    const whereClause = `WHERE ${conditions.join(" AND ")}`;

    const countRows: Array<{ totalItems: number }> =
      await this.dataSource.query(
        `
          SELECT COUNT(*)::int AS "totalItems"
          FROM products p
          ${whereClause}
        `,
        parameters,
      );

    const totalItems = countRows[0]?.totalItems ?? 0;
    const offset = (page - 1) * limit;

    const dataParameters = [...parameters, limit, offset];

    const rows: CatalogProduct[] = await this.dataSource.query(
      `
        SELECT
          p.id,
          p.product_code AS "productCode",
          p.name,
          p.category,
          p.description,
          p.status,
          p.created_at AS "createdAt",
          p.updated_at AS "updatedAt",
          COUNT(v.id)::int AS "variantCount"
        FROM products p
        LEFT JOIN product_variants v
          ON v.product_id = p.id
          AND v.business_id = p.business_id
        ${whereClause}
        GROUP BY p.id
        ORDER BY p.created_at DESC, p.id ASC
        LIMIT $${parameters.length + 1}
        OFFSET $${parameters.length + 2}
      `,
      dataParameters,
    );

    return {
      data: rows,
      meta: {
        page,
        limit,
        totalItems,
        totalPages: Math.ceil(totalItems / limit),
      },
    };
  }
}
