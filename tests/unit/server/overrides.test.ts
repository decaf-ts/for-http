import { jest } from "@jest/globals";
import { it } from "@decaf-ts/for-testing";
import { Adapter, Context } from "@decaf-ts/core";
import { RamTransformer } from "../../../src/server";
import "../../../src/server";

describe("for-http/server overrides single owner", () => {
  it("installs Adapter.transformerFor and Adapter.flavoursToTransform", () => {
    expect(typeof (Adapter as any).transformerFor).toBe("function");
    expect(typeof (Adapter as any).flavoursToTransform).toBe("function");
    expect((Adapter as any).flavoursToTransform()).toContain("ram");
    expect((Adapter as any).transformerFor("ram")).toBe(RamTransformer);
    expect((Adapter as any).transformerFor("missing-flavour")).toBeUndefined();
  });

  it("resolves transformerFor from adapter instances via their alias", () => {
    expect((Adapter as any).transformerFor({ alias: "ram" })).toBe(
      RamTransformer
    );
  });

  it("installs Context.prototype.toResponse and stamps x-pending-task only when pending", () => {
    expect(typeof (Context as any).prototype.toResponse).toBe("function");
    const toResponse = (Context as any).prototype.toResponse as (
      this: any,
      res: any
    ) => any;
    const pending = { id: "task-1" };
    const res = { header: jest.fn() };

    const returned = toResponse.call({ pending: () => pending }, res);

    expect(returned).toBe(res);
    expect(res.header).toHaveBeenCalledTimes(1);
    expect(res.header).toHaveBeenCalledWith(
      "x-pending-task",
      JSON.stringify(pending)
    );

    const untouched = { header: jest.fn() };
    const returnedUntouched = toResponse.call(
      { pending: () => undefined },
      untouched
    );
    expect(returnedUntouched).toBe(untouched);
    expect(untouched.header).not.toHaveBeenCalled();
  });

  it("is defensive for null/undefined responses and missing or non-function header", () => {
    const toResponse = (Context as any).prototype.toResponse as (
      this: any,
      res: any
    ) => any;
    const pending = { id: "task-2" };
    const ctx = { pending: () => pending };

    expect(toResponse.call(ctx, null)).toBeNull();
    expect(toResponse.call(ctx, undefined)).toBeUndefined();

    const noHeader: Record<string, unknown> = {};
    expect(toResponse.call(ctx, noHeader)).toBe(noHeader);

    const nonFunctionHeader = { header: "not-a-function" };
    expect(toResponse.call(ctx, nonFunctionHeader)).toBe(nonFunctionHeader);
  });
});
