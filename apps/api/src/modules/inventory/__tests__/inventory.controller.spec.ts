import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from "@nestjs/common";

import type { AuthenticatedRequest } from "../../auth/types/authenticated-user.type";
import { InventoryController } from "../inventory.controller";
import { InventoryService } from "../inventory.service";
import { ListInventoryQueryDto } from "../dto/list-inventory-query.dto";
import { CreateInventoryAdjustmentDto } from "../dto/create-inventory-adjustment.dto";
import type { InventoryAdjustmentResponse } from "../types/inventory.types";

describe("InventoryController", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const businessId = "550e8400-e29b-41d4-a716-446655440001";
  const otherBusinessId = "550e8400-e29b-41d4-a716-446655440002";
  const inventoryId = "550e8400-e29b-41d4-a716-446655440003";
  const otherUserId = "550e8400-e29b-41d4-a716-446655440004";
  const idempotencyKey = "550e8400-e29b-41d4-a716-446655440005";

  let controller: InventoryController;

  let inventoryService: jest.Mocked<
    Pick<InventoryService, "listInventory" | "createAdjustment">
  >;

  const createRequest = (
    selectedBusinessId: string,
    selectedUserId: string = userId,
  ): AuthenticatedRequest => ({
    user: {
      userId: selectedUserId,
      businessId: selectedBusinessId,
      role: "inventory_manager",
    },
  });

  const createAdjustmentDto = (): CreateInventoryAdjustmentDto =>
    Object.assign(new CreateInventoryAdjustmentDto(), {
      quantityDelta: -2,
      reason: "damaged_stock",
      notes: "Two units damaged during storage",
      idempotencyKey,
    });

  const createAdjustmentResponse = (
    performedByUserId: string = userId,
  ): InventoryAdjustmentResponse => ({
    inventoryId,
    movementId: "105",
    sku: "FIM-DRE-078-MIBL-XL",
    movementType: "MANUAL_ADJUSTMENT",
    quantityBefore: 10,
    quantityDelta: -2,
    quantityAfter: 8,
    reason: "damaged_stock",
    notes: "Two units damaged during storage",
    performedByUserId,
    idempotencyKey,
    createdAt: new Date("2026-12-18T12:00:00.000Z"),
  });

  beforeEach(() => {
    inventoryService = {
      listInventory: jest.fn(),
      createAdjustment: jest.fn(),
    };

    controller = new InventoryController(
      inventoryService as unknown as InventoryService,
    );
  });

  describe("listInventory", () => {
    it("passes authenticated business context and query to the service", async () => {
      const request = createRequest(businessId);

      const query = Object.assign(new ListInventoryQueryDto(), {
        search: "gown",
        stockStatus: "low_stock" as const,
        page: 2,
        limit: 10,
      });

      const expectedResponse = {
        data: [],
        meta: {
          page: 2,
          limit: 10,
          totalItems: 0,
          totalPages: 0,
        },
      };

      inventoryService.listInventory.mockResolvedValue(expectedResponse);

      const result = await controller.listInventory(request, query);

      expect(inventoryService.listInventory).toHaveBeenCalledWith(
        businessId,
        query,
      );

      expect(result).toEqual(expectedResponse);
    });

    it("uses the authenticated business rather than another business", async () => {
      const request = createRequest(otherBusinessId);
      const query = new ListInventoryQueryDto();

      inventoryService.listInventory.mockResolvedValue({
        data: [],
        meta: {
          page: 1,
          limit: 20,
          totalItems: 0,
          totalPages: 0,
        },
      });

      await controller.listInventory(request, query);

      expect(inventoryService.listInventory).toHaveBeenCalledWith(
        otherBusinessId,
        query,
      );

      expect(inventoryService.listInventory).not.toHaveBeenCalledWith(
        businessId,
        query,
      );
    });

    it("rejects requests without authenticated business context", () => {
      const request = {} as AuthenticatedRequest;
      const query = new ListInventoryQueryDto();

      expect(() => controller.listInventory(request, query)).toThrow(
        UnauthorizedException,
      );

      expect(inventoryService.listInventory).not.toHaveBeenCalled();
    });
  });

  describe("createAdjustment", () => {
    it("passes authenticated context, inventory identifier and DTO to the service", async () => {
      const request = createRequest(businessId);
      const dto = createAdjustmentDto();
      const expectedResponse = createAdjustmentResponse();

      inventoryService.createAdjustment.mockResolvedValue(expectedResponse);

      const result = await controller.createAdjustment(
        request,
        inventoryId,
        dto,
      );

      expect(inventoryService.createAdjustment).toHaveBeenCalledTimes(1);

      expect(inventoryService.createAdjustment).toHaveBeenCalledWith(
        businessId,
        userId,
        inventoryId,
        dto,
      );

      expect(result).toEqual(expectedResponse);
      expect(inventoryService.listInventory).not.toHaveBeenCalled();
    });

    it("uses the selected authenticated business and responsible user", async () => {
      const request = createRequest(otherBusinessId, otherUserId);
      const dto = createAdjustmentDto();

      inventoryService.createAdjustment.mockResolvedValue(
        createAdjustmentResponse(otherUserId),
      );

      await controller.createAdjustment(request, inventoryId, dto);

      // Tenant ownership and user accountability must come
      // from the authenticated request context.
      expect(inventoryService.createAdjustment).toHaveBeenCalledWith(
        otherBusinessId,
        otherUserId,
        inventoryId,
        dto,
      );

      expect(inventoryService.createAdjustment).not.toHaveBeenCalledWith(
        businessId,
        userId,
        inventoryId,
        dto,
      );
    });

    it("rejects requests without an authenticated user object", () => {
      const request = {} as AuthenticatedRequest;
      const dto = createAdjustmentDto();

      expect(() =>
        controller.createAdjustment(request, inventoryId, dto),
      ).toThrow(UnauthorizedException);

      expect(inventoryService.createAdjustment).not.toHaveBeenCalled();
    });

    it("rejects requests without authenticated business context", () => {
      const request = createRequest("");
      const dto = createAdjustmentDto();

      expect(() =>
        controller.createAdjustment(request, inventoryId, dto),
      ).toThrow(UnauthorizedException);

      expect(inventoryService.createAdjustment).not.toHaveBeenCalled();
    });

    it("rejects requests without an authenticated user identifier", () => {
      const request = createRequest(businessId, "");
      const dto = createAdjustmentDto();

      expect(() =>
        controller.createAdjustment(request, inventoryId, dto),
      ).toThrow(UnauthorizedException);

      expect(inventoryService.createAdjustment).not.toHaveBeenCalled();
    });

    it("propagates stock validation errors from the service", async () => {
      const request = createRequest(businessId);
      const dto = createAdjustmentDto();

      const error = new BadRequestException(
        "Adjustment would result in negative available stock.",
      );

      inventoryService.createAdjustment.mockRejectedValue(error);

      // Operational validation remains the responsibility
      // of the inventory service.
      await expect(
        controller.createAdjustment(request, inventoryId, dto),
      ).rejects.toBe(error);
    });

    it("propagates idempotency conflicts from the service", async () => {
      const request = createRequest(businessId);
      const dto = createAdjustmentDto();

      const error = new ConflictException(
        "Idempotency key has already been used for a different operation.",
      );

      inventoryService.createAdjustment.mockRejectedValue(error);

      await expect(
        controller.createAdjustment(request, inventoryId, dto),
      ).rejects.toBe(error);
    });
  });
});
