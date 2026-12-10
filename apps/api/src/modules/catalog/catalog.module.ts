import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { Product } from "./entities/product.entity";
import { ProductVariant } from "./entities/product-variant.entity";
import { CatalogService } from "./catalog.service";
import { CatalogController } from "./catalog.controller";
import { CatalogVariantsController } from "./catalog-variants.controller";

/**
 * Provides the product catalogue foundation.
 *
 * Products and variants are registered with TypeORM while
 * database schema changes remain controlled by migrations.
 *
 * Controllers and services will be introduced separately
 * after reviewing the existing authorization conventions.
 */
@Module({
  imports: [TypeOrmModule.forFeature([Product, ProductVariant])],
  controllers: [CatalogController, CatalogVariantsController],
  providers: [CatalogService],
})
export class CatalogModule {}
