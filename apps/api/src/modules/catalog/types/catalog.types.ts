import type { ProductStatus } from "../entities/product.entity";

/**
 * Public representation of a product returned by the catalogue API.
 *
 * Business ownership is resolved through authentication and is
 * intentionally excluded from the response.
 */
export interface CatalogProduct {
  id: string;
  productCode: string | null;
  name: string;
  category: string | null;
  description: string | null;
  status: ProductStatus;
  variantCount: number;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Pagination metadata follows the existing inventory API contract.
 */
export interface CatalogPaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

/**
 * Standard response for paginated catalogue listings.
 */
export interface ProductListResponse {
  data: CatalogProduct[];
  meta: CatalogPaginationMeta;
}
