import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UnauthorizedException,
} from "@nestjs/common";

import { Roles } from "../auth/decorators/roles.decorator";
import type { AuthenticatedRequest } from "../auth/types/authenticated-user.type";
import { CatalogService } from "./catalog.service";
import { UpdateProductVariantDto } from "./dto/update-product-variant.dto";
import type { ProductVariant } from "./entities/product-variant.entity";

@Controller("catalog/variants")
export class CatalogVariantsController {
  constructor(private readonly catalogService: CatalogService) {}

  /**
   * Updates a variant belonging to the authenticated business.
   *
   * Only authorized catalogue managers can edit variants.
   * Database safeguards protect existing inventory relationships.
   * This operation never modifies inventory quantities.
   */
  @Patch(":variantId")
  @Roles("owner", "admin", "inventory_manager")
  updateProductVariant(
    @Req() request: AuthenticatedRequest,
    @Param("variantId", new ParseUUIDPipe()) variantId: string,
    @Body() dto: UpdateProductVariantDto,
  ): Promise<ProductVariant> {
    const businessId = request.user?.businessId;

    if (!businessId) {
      throw new UnauthorizedException(
        "Authenticated business context required",
      );
    }

    return this.catalogService.updateProductVariant(businessId, variantId, dto);
  }

  /**
   * Links a variant to an existing inventory record with the same SKU.
   *
   * Business ownership and SKU matching are enforced by the service.
   * This operation never adjusts stock quantities.
   */
  @Post(":variantId/inventory-link")
  @HttpCode(HttpStatus.OK)
  @Roles("owner", "admin", "inventory_manager")
  linkVariantToInventory(
    @Req() request: AuthenticatedRequest,
    @Param("variantId", new ParseUUIDPipe()) variantId: string,
  ): Promise<{
    businessId: string;
    variantId: string;
    inventorySkuId: string;
    createdAt: Date;
  }> {
    const businessId = request.user?.businessId;

    if (!businessId) {
      throw new UnauthorizedException(
        "Authenticated business context required",
      );
    }

    return this.catalogService.linkVariantToInventory(businessId, variantId);
  }
}
