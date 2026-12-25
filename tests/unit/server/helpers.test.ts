import { it } from "@decaf-ts/for-testing";
import { BaseModel, column, ModelService, pk, Repository, Service, table } from "@decaf-ts/core";
import { BaseError, InternalError, composed } from "@decaf-ts/db-decorators";
import { description } from "@decaf-ts/decoration";
import { model } from "@decaf-ts/decorator-validation";
import {
  getRouteParametersFromModel,
  resolvePersistence,
  toDecafError,
} from "../../../src/server/controllers/helpers";

@table("helper_plain")
@model()
@description("Plain model description")
class PlainHelperModel extends BaseModel {
  @pk()
  id!: string;

  @column()
  name!: string;
}

@table("helper_composed")
@model()
@description("Composed model description")
class ComposedHelperModel extends BaseModel {
  @pk()
  @composed(["code", "market"], ":")
  id!: string;

  @column()
  code!: string;

  @column()
  market!: string;
}

@table("helper_composed_duplicate")
@model()
class DuplicateComposedHelperModel extends BaseModel {
  @pk()
  @composed(["code", "code", "market"], ":")
  id!: string;

  @column()
  code!: string;

  @column()
  market!: string;
}

@table("helper_composed_no_separator")
@model()
class NoSeparatorComposedHelperModel extends BaseModel {
  @pk()
  @composed(["code", "market"])
  id!: string;

  @column()
  code!: string;

  @column()
  market!: string;
}

describe("for-http server controller helpers", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("toDecafError", () => {
    it("passes an existing BaseError through unchanged", () => {
      const original = new InternalError("already decaf");
      expect(toDecafError(original, "fallback")).toBe(original);
    });

    it("wraps an Error with the fallback prefix and original message", () => {
      const error = toDecafError(new Error("boom"), "Route failed");
      expect(error).toBeInstanceOf(BaseError);
      expect(error).toBeInstanceOf(InternalError);
      expect(error.message).toContain("Route failed: boom");
    });

    it("wraps a non-Error value with the fallback message", () => {
      const error = toDecafError("plain failure", "Route failed");
      expect(error).toBeInstanceOf(InternalError);
      expect(error.message).toContain("Route failed");
      expect(error.message).not.toContain("plain failure");
    });
  });

  describe("getRouteParametersFromModel", () => {
    it("derives a plain primary key route", () => {
      const result = getRouteParametersFromModel(PlainHelperModel);
      expect(result.path).toBe(":id");
      expect(result.description).toBe("Plain model description");
      expect(result.keys).toEqual(["id"]);
      expect(result.getPK("abc")).toBe("abc");
    });

    it("derives composed keys and joins them with the declared separator", () => {
      const result = getRouteParametersFromModel(ComposedHelperModel);
      expect(result.path).toBe(":code/:market");
      expect(result.description).toBe("Composed model description");
      expect(result.keys).toEqual(["code", "market"]);
      expect(result.getPK("P1", "M2")).toBe("P1:M2");
    });

    it("deduplicates repeated composed keys while preserving order", () => {
      const result = getRouteParametersFromModel(DuplicateComposedHelperModel);
      expect(result.path).toBe(":code/:market");
      expect(result.keys).toEqual(["code", "market"]);
      expect(result.getPK("P1", "M2")).toBe("P1:M2");
    });

    it("joins composed keys with the default separator when none is declared", () => {
      const result = getRouteParametersFromModel(
        NoSeparatorComposedHelperModel
      );
      expect(result.path).toBe(":code/:market");
      expect(result.keys).toEqual(["code", "market"]);
      expect(result.getPK("P1", "M2")).toBe("P1_M2");
    });
  });

  describe("resolvePersistence", () => {
    it("prefers a Service registered for the model", () => {
      const service = { kind: "service" };
      const getSpy = jest
        .spyOn(Service, "get")
        .mockImplementation((() => service) as any);
      const modelServiceSpy = jest.spyOn(ModelService, "getService");
      const repoSpy = jest.spyOn(Repository, "forModel");

      expect(resolvePersistence(PlainHelperModel as any)).toBe(service);
      expect(getSpy).toHaveBeenCalledWith(PlainHelperModel);
      expect(modelServiceSpy).not.toHaveBeenCalled();
      expect(repoSpy).not.toHaveBeenCalled();
    });

    it("falls back to ModelService.getService when Service.get throws", () => {
      const modelService = { kind: "modelService" };
      const getSpy = jest.spyOn(Service, "get").mockImplementation(() => {
        throw new InternalError("no service");
      });
      const modelServiceSpy = jest
        .spyOn(ModelService, "getService")
        .mockImplementation((() => modelService) as any);
      const repoSpy = jest.spyOn(Repository, "forModel");

      expect(resolvePersistence(PlainHelperModel as any)).toBe(modelService);
      expect(getSpy).toHaveBeenCalledWith(PlainHelperModel);
      expect(modelServiceSpy).toHaveBeenCalledWith(PlainHelperModel);
      expect(repoSpy).not.toHaveBeenCalled();
    });

    it("falls back to Repository.forModel when both service lookups fail", () => {
      const repository = { kind: "repository" };
      jest.spyOn(Service, "get").mockImplementation(() => {
        throw new InternalError("no service");
      });
      const modelServiceSpy = jest
        .spyOn(ModelService, "getService")
        .mockImplementation(() => {
          throw new InternalError("no model service");
        });
      const repoSpy = jest
        .spyOn(Repository, "forModel")
        .mockImplementation((() => repository) as any);

      expect(resolvePersistence(PlainHelperModel as any)).toBe(repository);
      expect(modelServiceSpy).toHaveBeenCalledWith(PlainHelperModel);
      expect(repoSpy).toHaveBeenCalledWith(PlainHelperModel);
    });
  });
});
