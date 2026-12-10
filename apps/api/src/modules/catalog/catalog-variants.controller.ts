import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
} from "@nestjs/common";

import { Roles } from "../auth/decorators/roles.decorator";
import type { AuthenticatedRequest } from "../auth/types/authenticated-user.type";
import { CatalogService } from "./catalog.service";

@Controller("catalog/variants")
export class CatalogVariantsController {
  constructor(private readonly catalogService: CatalogService) {}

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
