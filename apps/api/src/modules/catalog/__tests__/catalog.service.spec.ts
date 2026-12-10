import { DataSource } from "typeorm";

import { CatalogService } from "../catalog.service";
import { ListProductsQueryDto } from "../dto/list-products-query.dto";

describe("CatalogService", () => {
  let service: CatalogService;
  let dataSource: jest.Mocked<Pick<DataSource, "query">>;

  const businessId = "11111111-1111-4111-8111-111111111111";

  beforeEach(() => {
    // Mock the database boundary so tests cannot modify real records.
    dataSource = {
      query: jest.fn(),
    };

    service = new CatalogService(dataSource as unknown as DataSource);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  /**
   * Catalogue listing executes two queries:
   * one for the total count and another for paginated products.
   */
  const mockQueries = (totalItems: number, products: unknown[] = []): void => {
    dataSource.query
      .mockResolvedValueOnce([{ totalItems }])
      .mockResolvedValueOnce(products);
  };

  it("returns default pagination when no filters are provided", async () => {
    mockQueries(30);

    const result = await service.listProducts(
      businessId,
      new ListProductsQueryDto(),
    );

    expect(result).toEqual({
      data: [],
      meta: {
        page: 1,
        limit: 25,
        totalItems: 30,
        totalPages: 2,
      },
    });

    expect(dataSource.query).toHaveBeenCalledTimes(2);

    const resultQuery = dataSource.query.mock.calls[1][0] as string;

    expect(resultQuery).toContain("ORDER BY p.created_at DESC, p.id ASC");
    expect(resultQuery).toContain("LIMIT $2");
    expect(resultQuery).toContain("OFFSET $3");
  });

  it("scopes both queries to the authenticated business", async () => {
    mockQueries(1);

    await service.listProducts(businessId, new ListProductsQueryDto());

    const countCall = dataSource.query.mock.calls[0];
    const resultCall = dataSource.query.mock.calls[1];

    // Tenant isolation must apply to both counting and retrieval.
    expect(countCall[0]).toContain("p.business_id = $1");
    expect(resultCall[0]).toContain("p.business_id = $1");

    expect(countCall[1]).toEqual([businessId]);
    expect(resultCall[1]).toEqual([businessId, 25, 0]);
  });

  it("searches product names and codes using a bound parameter", async () => {
    mockQueries(1);

    const query = Object.assign(new ListProductsQueryDto(), {
      search: "  evening dress  ",
    });

    await service.listProducts(businessId, query);

    const countCall = dataSource.query.mock.calls[0];
    const resultCall = dataSource.query.mock.calls[1];

    expect(countCall[0]).toContain("p.name ILIKE $2");
    expect(countCall[0]).toContain("p.product_code ILIKE $2");

    expect(countCall[1]).toEqual([businessId, "%evening dress%"]);

    expect(resultCall[1]).toEqual([businessId, "%evening dress%", 25, 0]);

    // Search input must never be inserted directly into SQL.
    expect(countCall[0]).not.toContain("evening dress");
    expect(resultCall[0]).not.toContain("evening dress");
  });

  it("applies status filtering to both queries", async () => {
    mockQueries(4);

    const query = Object.assign(new ListProductsQueryDto(), {
      status: "active" as const,
    });

    const result = await service.listProducts(businessId, query);

    expect(dataSource.query.mock.calls[0][0]).toContain("p.status = $2");

    expect(dataSource.query.mock.calls[1][0]).toContain("p.status = $2");

    expect(dataSource.query.mock.calls[0][1]).toEqual([businessId, "active"]);

    expect(dataSource.query.mock.calls[1][1]).toEqual([
      businessId,
      "active",
      25,
      0,
    ]);

    expect(result.meta.totalItems).toBe(4);
  });

  it("combines search and status filters correctly", async () => {
    mockQueries(2);

    const query = Object.assign(new ListProductsQueryDto(), {
      search: "winter",
      status: "draft" as const,
    });

    await service.listProducts(businessId, query);

    const countCall = dataSource.query.mock.calls[0];
    const resultCall = dataSource.query.mock.calls[1];

    expect(countCall[0]).toContain("p.business_id = $1");
    expect(countCall[0]).toContain("p.name ILIKE $2");
    expect(countCall[0]).toContain("p.status = $3");

    expect(countCall[1]).toEqual([businessId, "%winter%", "draft"]);

    expect(resultCall[1]).toEqual([businessId, "%winter%", "draft", 25, 0]);
  });

  it("calculates the correct offset for later pages", async () => {
    mockQueries(65);

    const query = Object.assign(new ListProductsQueryDto(), {
      page: 3,
      limit: 10,
    });

    const result = await service.listProducts(businessId, query);

    expect(dataSource.query.mock.calls[1][1]).toEqual([businessId, 10, 20]);

    expect(result.meta).toEqual({
      page: 3,
      limit: 10,
      totalItems: 65,
      totalPages: 7,
    });
  });

  it("returns zero total pages for an empty catalogue", async () => {
    mockQueries(0);

    const result = await service.listProducts(
      businessId,
      new ListProductsQueryDto(),
    );

    expect(result).toEqual({
      data: [],
      meta: {
        page: 1,
        limit: 25,
        totalItems: 0,
        totalPages: 0,
      },
    });
  });

  it("returns product records with variant counts", async () => {
    const createdAt = new Date("2026-12-01T10:00:00.000Z");
    const updatedAt = new Date("2026-12-02T10:00:00.000Z");

    const product = {
      id: "22222222-2222-4222-8222-222222222222",
      productCode: "FIM-DRE-006",
      name: "Elegant Evening Dress",
      category: "Dresses",
      description: "Premium eveningwear",
      status: "active",
      variantCount: 3,
      createdAt,
      updatedAt,
    };

    mockQueries(1, [product]);

    const result = await service.listProducts(
      businessId,
      new ListProductsQueryDto(),
    );

    expect(result.data).toEqual([product]);
    expect(result.data[0].variantCount).toBe(3);

    // Variant counting must also respect business ownership.
    const resultQuery = dataSource.query.mock.calls[1][0] as string;

    expect(resultQuery).toContain("COUNT(v.id)::int");
    expect(resultQuery).toContain("v.product_id = p.id");
    expect(resultQuery).toContain("v.business_id = p.business_id");
  });

  it("uses the same filters for count and result queries", async () => {
    mockQueries(5);

    const query = Object.assign(new ListProductsQueryDto(), {
      search: "dress",
      status: "active" as const,
      page: 2,
      limit: 10,
    });

    await service.listProducts(businessId, query);

    const countCall = dataSource.query.mock.calls[0];
    const resultCall = dataSource.query.mock.calls[1];

    // Pagination parameters are appended only to the result query.
    expect(resultCall[1]).toEqual([...(countCall[1] as unknown[]), 10, 10]);

    expect(countCall[0]).toContain("p.business_id = $1");
    expect(resultCall[0]).toContain("p.business_id = $1");

    expect(countCall[0]).toContain("p.status = $3");
    expect(resultCall[0]).toContain("p.status = $3");
  });

  it("does not execute inventory writes when listing products", async () => {
    mockQueries(0);

    await service.listProducts(businessId, new ListProductsQueryDto());

    for (const [sql] of dataSource.query.mock.calls) {
      const statement = sql as string;

      expect(statement).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE)\b/i);

      expect(statement).not.toContain("inventory_skus");
      expect(statement).not.toContain("inventory_movements");
    }
  });
});
