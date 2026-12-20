import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from "@nestjs/common";

import { Roles } from "../auth/decorators/roles.decorator";
import type { AuthenticatedRequest } from "../auth/types/authenticated-user.type";

import { CreateInventoryAdjustmentDto } from "./dto/create-inventory-adjustment.dto";
import { ListInventoryQueryDto } from "./dto/list-inventory-query.dto";
import { InventoryService } from "./inventory.service";

import type {
  InventoryAdjustmentResponse,
  InventoryListResponse,
} from "./types/inventory.types";

/**
 * Provides authenticated access to business inventory.
 *
 * The global authentication guard validates identity and business
 * membership before requests reach this controller.
 */
@Controller("inventory")
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  /**
   * GET /api/inventory
   *
   * Returns inventory belonging to the authenticated business.
   * Query validation is handled by the global ValidationPipe.
   */
  @Get()
  listInventory(
    @Req() request: AuthenticatedRequest,
    @Query() query: ListInventoryQueryDto,
  ): Promise<InventoryListResponse> {
    const businessId = request.user?.businessId;

    if (!businessId) {
      throw new UnauthorizedException(
        "Authenticated business context required",
      );
    }

    return this.inventoryService.listInventory(businessId, query);
  }

  /**
   * POST /api/inventory/:inventoryId/adjustments
   *
   * Allows authorized business members to adjust available stock.
   * Business ownership and user accountability are resolved exclusively
   * from the authenticated request.
   *
   * The service handles stock validation, transaction management,
   * idempotency and inventory movement recording.
   */
  @Post(":inventoryId/adjustments")
  @HttpCode(HttpStatus.OK)
  @Roles("owner", "admin", "inventory_manager")
  createAdjustment(
    @Req() request: AuthenticatedRequest,
    @Param("inventoryId", new ParseUUIDPipe()) inventoryId: string,
    @Body() dto: CreateInventoryAdjustmentDto,
  ): Promise<InventoryAdjustmentResponse> {
    const businessId = request.user?.businessId;
    const userId = request.user?.userId;

    if (!businessId || !userId) {
      throw new UnauthorizedException(
        "Authenticated business and user context required",
      );
    }

    return this.inventoryService.createAdjustment(
      businessId,
      userId,
      inventoryId,
      dto,
    );
  }
}
