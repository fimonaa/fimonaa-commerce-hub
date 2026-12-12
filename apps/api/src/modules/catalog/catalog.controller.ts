import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import { Roles } from "../auth/decorators/roles.decorator";
import type { AuthenticatedRequest } from "../auth/types/authenticated-user.type";
import type { ProductListResponse } from "./types/catalog.types";

import type { Product } from "./entities/product.entity";
import type { ProductVariant } from "./entities/product-variant.entity";

import { CatalogService } from "./catalog.service";
import { ListProductsQueryDto } from "./dto/list-products-query.dto";
import { CreateProductDto } from "./dto/create-product.dto";
import { CreateProductVariantDto } from "./dto/create-product-variant.dto";
import { UpdateProductDto } from "./dto/update-product.dto";

/**
 * Provides authenticated access to the product catalogue.
 *
 * The global authentication guard validates the user's identity
 * and business membership before requests reach this controller.
 */
@Controller("catalog/products")
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  /**
   * Creates a draft product for the authenticated business.
   *
   * Only roles responsible for catalogue management can create products.
   * Business ownership is resolved from the authenticated request,
   * never from client-provided product data.
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Roles("owner", "admin", "inventory_manager")
  createProduct(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateProductDto,
  ): Promise<Product> {
    const businessId = request.user?.businessId;

    if (!businessId) {
      throw new UnauthorizedException(
        "Authenticated business context required",
      );
    }

    return this.catalogService.createProduct(businessId, dto);
  }

  /**
   * Updates an existing product within the authenticated business.
   *
   * Only catalogue management roles may modify product details.
   * The service enforces tenant isolation and updates only the
   * explicitly supplied fields without changing inventory.
   */
  @Patch(":productId")
  @Roles("owner", "admin", "inventory_manager")
  updateProduct(
    @Req() request: AuthenticatedRequest,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Body() dto: UpdateProductDto,
  ): Promise<Product> {
    const businessId = request.user?.businessId;

    if (!businessId) {
      throw new UnauthorizedException(
        "Authenticated business context required",
      );
    }

    return this.catalogService.updateProduct(businessId, productId, dto);
  }

  /**
   * Creates a variant under a product owned by the authenticated business.
   *
   * The service verifies product ownership before inserting the variant.
   * Neither inventory records nor stock quantities are modified.
   */
  @Post(":productId/variants")
  @HttpCode(HttpStatus.CREATED)
  @Roles("owner", "admin", "inventory_manager")
  createProductVariant(
    @Req() request: AuthenticatedRequest,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Body() dto: CreateProductVariantDto,
  ): Promise<ProductVariant> {
    const businessId = request.user?.businessId;

    if (!businessId) {
      throw new UnauthorizedException(
        "Authenticated business context required",
      );
    }

    return this.catalogService.createProductVariant(businessId, productId, dto);
  }

  /**
   * Links a catalogue variant to its existing inventory SKU.
   *
   * The service matches records within the authenticated business.
   * No inventory quantities or stock movements are modified.
   */
  @Post("/variants/:variantId/inventory-link")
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

  /**
   * GET /api/catalog/products
   *
   * All active business members may view their own catalogue.
   * The business identifier comes exclusively from the
   * authenticated request context.
   */
  @Get()
  @Roles("owner", "admin", "inventory_manager", "operator", "viewer")
  listProducts(
    @Req() request: AuthenticatedRequest,
    @Query() query: ListProductsQueryDto,
  ): Promise<ProductListResponse> {
    const businessId = request.user?.businessId;

    if (!businessId) {
      throw new UnauthorizedException(
        "Authenticated business context required",
      );
    }

    return this.catalogService.listProducts(businessId, query);
  }
}
