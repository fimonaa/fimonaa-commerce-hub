import { BadRequestException, ValidationPipe } from "@nestjs/common";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";

import { CreateInventoryAdjustmentDto } from "../dto/create-inventory-adjustment.dto";

describe("CreateInventoryAdjustmentDto", () => {
  const validPayload = {
    quantityDelta: -2,
    reason: "damaged_stock",
    notes: "Two units damaged during storage",
    idempotencyKey: "550e8400-e29b-41d4-a716-446655440000",
  };

  // Keep validation options aligned with the global API configuration.
  const validationOptions = {
    whitelist: true,
    forbidNonWhitelisted: true,
  };

  async function validatePayload(payload: Record<string, unknown>) {
    const dto = plainToInstance(CreateInventoryAdjustmentDto, payload);

    return validate(dto, validationOptions);
  }

  describe("valid adjustments", () => {
    it("accepts a negative quantity adjustment", async () => {
      const errors = await validatePayload(validPayload);

      expect(errors).toHaveLength(0);
    });

    it("accepts a positive quantity adjustment", async () => {
      const errors = await validatePayload({
        ...validPayload,
        quantityDelta: 5,
      });

      expect(errors).toHaveLength(0);
    });

    it("accepts an adjustment without optional notes", async () => {
      const payload: Omit<typeof validPayload, "notes"> & {
        notes?: string;
      } = { ...validPayload };

      delete payload.notes;

      const errors = await validatePayload(payload);

      expect(errors).toHaveLength(0);
    });

    it("accepts empty notes", async () => {
      const errors = await validatePayload({
        ...validPayload,
        notes: "",
      });

      expect(errors).toHaveLength(0);
    });

    it("trims reason and notes", async () => {
      const dto = plainToInstance(CreateInventoryAdjustmentDto, {
        ...validPayload,
        reason: "  damaged_stock  ",
        notes: "  Damaged during storage  ",
      });

      const errors = await validate(dto, validationOptions);

      expect(errors).toHaveLength(0);
      expect(dto.reason).toBe("damaged_stock");
      expect(dto.notes).toBe("Damaged during storage");
    });
  });

  describe("quantity validation", () => {
    // Validate the storage boundaries of PostgreSQL INTEGER.
    it.each([-2147483648, 2147483647])(
      "accepts integer boundary %s",
      async (quantityDelta) => {
        const errors = await validatePayload({
          ...validPayload,
          quantityDelta,
        });

        expect(errors).toHaveLength(0);
      },
    );

    it.each([
      0,
      1.5,
      -1.5,
      "5",
      "-5",
      null,
      undefined,
      true,
      false,
      {},
      [],
      NaN,
      Infinity,
      -Infinity,
      -2147483649,
      2147483648,
    ])("rejects invalid quantity %p", async (quantityDelta) => {
      const errors = await validatePayload({
        ...validPayload,
        quantityDelta,
      });

      expect(errors.some((error) => error.property === "quantityDelta")).toBe(
        true,
      );
    });
  });

  describe("reason validation", () => {
    it.each(["a", "a".repeat(100)])(
      "accepts a reason within the supported length",
      async (reason) => {
        const errors = await validatePayload({
          ...validPayload,
          reason,
        });

        expect(errors).toHaveLength(0);
      },
    );

    it.each(["", "   ", "\t\n", null, undefined, 123, {}, [], "a".repeat(101)])(
      "rejects invalid reason %p",
      async (reason) => {
        const errors = await validatePayload({
          ...validPayload,
          reason,
        });

        expect(errors.some((error) => error.property === "reason")).toBe(true);
      },
    );
  });

  describe("notes validation", () => {
    it("accepts notes containing exactly 1000 characters", async () => {
      const errors = await validatePayload({
        ...validPayload,
        notes: "a".repeat(1000),
      });

      expect(errors).toHaveLength(0);
    });

    it.each([null, 123, true, {}, [], "a".repeat(1001)])(
      "rejects invalid notes %p",
      async (notes) => {
        const errors = await validatePayload({
          ...validPayload,
          notes,
        });

        expect(errors.some((error) => error.property === "notes")).toBe(true);
      },
    );
  });

  describe("idempotency key validation", () => {
    it.each(["", "invalid-uuid", "550e8400", null, undefined, 123, {}, []])(
      "rejects invalid idempotency key %p",
      async (idempotencyKey) => {
        const errors = await validatePayload({
          ...validPayload,
          idempotencyKey,
        });

        expect(
          errors.some((error) => error.property === "idempotencyKey"),
        ).toBe(true);
      },
    );
  });

  describe("unexpected request properties", () => {
    // Tenant identity and audit information must be controlled
    // by the authenticated context and inventory service.
    it.each([
      "businessId",
      "userId",
      "inventoryId",
      "sku",
      "availableStock",
      "quantityAfter",
      "movementType",
      "performedByUserId",
    ])("rejects unexpected property %s", async (property) => {
      const errors = await validatePayload({
        ...validPayload,
        [property]: "unexpected-value",
      });

      expect(
        errors.some(
          (error) =>
            error.property === property &&
            error.constraints?.whitelistValidation !== undefined,
        ),
      ).toBe(true);
    });
  });

  describe("NestJS request validation", () => {
    // Reproduce the global ValidationPipe configuration without
    // starting the application or connecting to a database.
    const pipe = new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    });

    const metadata = {
      type: "body" as const,
      metatype: CreateInventoryAdjustmentDto,
    };

    it("transforms a valid request into a DTO instance", async () => {
      const result = await pipe.transform(
        {
          ...validPayload,
          reason: "  damaged_stock  ",
        },
        metadata,
      );

      expect(result).toBeInstanceOf(CreateInventoryAdjustmentDto);
      expect(result.reason).toBe("damaged_stock");
      expect(result.quantityDelta).toBe(-2);
    });

    it("rejects numeric strings without implicit conversion", async () => {
      await expect(
        pipe.transform(
          {
            ...validPayload,
            quantityDelta: "5",
          },
          metadata,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it("rejects client-supplied business identity", async () => {
      await expect(
        pipe.transform(
          {
            ...validPayload,
            businessId: "550e8400-e29b-41d4-a716-446655440001",
          },
          metadata,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it("rejects an empty request body", async () => {
      await expect(pipe.transform({}, metadata)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });
});
