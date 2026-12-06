import { jest } from "@jest/globals";
import { InternalError } from "@decaf-ts/db-decorators";
import {
  appendRouteGate,
  applyRouteGateExtension,
  dedupeRouteGates,
  evaluateBootstrapRouteGates,
  evaluateRequestRouteGates,
  routeGatesFor,
  ServerRoute,
  type RouteGateMetadata,
} from "../../../src/server";

function gate(overrides: Partial<RouteGateMetadata> = {}): RouteGateMetadata {
  return {
    keys: ["alpha"],
    match: "any",
    phase: "request",
    hideAs: 404,
    source: "controller",
    ...overrides,
  };
}

class GatedController {
  public list() {
    return "ok";
  }
}

describe("for-http route-gate vocabulary", () => {
  it("appends, stacks and dedupes route gates", () => {
    class Stacked {}
    appendRouteGate(Stacked, gate());
    appendRouteGate(Stacked, gate());
    expect(routeGatesFor(Stacked)).toHaveLength(1);

    appendRouteGate(Stacked, gate({ keys: ["beta"] }));
    expect(routeGatesFor(Stacked)).toHaveLength(2);

    // key order does not create a second gate
    appendRouteGate(Stacked, gate({ keys: ["beta", "gamma"] }));
    appendRouteGate(Stacked, gate({ keys: ["gamma", "beta"] }));
    expect(routeGatesFor(Stacked)).toHaveLength(3);

    expect(dedupeRouteGates([gate(), gate(), gate({ keys: ["beta"] })])).toHaveLength(2);
  });

  it("combines class and member gates for a method", () => {
    appendRouteGate(GatedController, gate({ keys: ["classFlag"] }));
    appendRouteGate(GatedController, gate({ keys: ["methodFlag"] }), "list");

    const gates = routeGatesFor(GatedController, "list");
    expect(gates.map((entry) => entry.keys[0])).toEqual(["classFlag", "methodFlag"]);

    // an identical member gate is deduped against the class gate
    appendRouteGate(GatedController, gate({ keys: ["classFlag"] }), "list");
    expect(routeGatesFor(GatedController, "list")).toHaveLength(2);
  });

  it("reads a member gate before any class gate is materialized", () => {
    // TypeScript applies member decorators before the class decorator, so the
    // member gate is written first in real usage.
    class MethodOnly {
      public m() {
        return "ok";
      }
    }
    appendRouteGate(MethodOnly, gate({ keys: ["methodFlag"] }), "m");
    expect(routeGatesFor(MethodOnly, "m")).toHaveLength(1);

    class MemberFirst {
      public m() {
        return "ok";
      }
    }
    appendRouteGate(MemberFirst, gate({ keys: ["methodFlag"] }), "m");
    appendRouteGate(MemberFirst, gate({ keys: ["classFlag"] }));
    expect(
      routeGatesFor(MemberFirst, "m")
        .map((entry) => entry.keys[0])
        .sort()
    ).toEqual(["classFlag", "methodFlag"]);
  });

  it("evaluates bootstrap gates synchronously and rejects a Promise", () => {
    const bootstrap = [gate({ phase: "bootstrap" })];
    expect(
      evaluateBootstrapRouteGates(bootstrap, {}, () => true)
    ).toBe(true);
    expect(
      evaluateBootstrapRouteGates(bootstrap, {}, () => false)
    ).toBe(false);
    expect(() =>
      evaluateBootstrapRouteGates(bootstrap, {}, async () => true)
    ).toThrow(InternalError);
    expect(() =>
      evaluateBootstrapRouteGates(bootstrap, {}, async () => true)
    ).toThrow(/must be synchronous/);
  });

  it("skips non-bootstrap gates during bootstrap evaluation", () => {
    const evaluate = jest.fn(() => true);
    expect(
      evaluateBootstrapRouteGates([gate({ phase: "request" })], {}, evaluate)
    ).toBe(true);
    expect(evaluate).not.toHaveBeenCalled();
  });

  it("fails request evaluation closed when the evaluator throws", async () => {
    const result = await evaluateRequestRouteGates(
      [gate({ hideAs: 404 })],
      {},
      () => {
        throw new Error("evaluator boom");
      }
    );
    expect(result).toEqual({ allowed: false, hideAs: 404 });
  });

  it("returns 404 by default and 403 when overridden on denial", async () => {
    await expect(
      evaluateRequestRouteGates([gate()], {}, () => false)
    ).resolves.toEqual({ allowed: false, hideAs: 404 });

    await expect(
      evaluateRequestRouteGates([gate({ hideAs: 403 })], {}, () => false)
    ).resolves.toEqual({ allowed: false, hideAs: 403 });

    await expect(
      evaluateRequestRouteGates([gate()], {}, () => true)
    ).resolves.toEqual({ allowed: true, hideAs: 404 });
  });

  it("limits a gate to the configured operations", async () => {
    const evaluate = jest.fn(() => false);
    const gated = [gate({ operations: ["list"] })];

    await expect(
      evaluateRequestRouteGates(gated, { route: { method: "GET", path: "/", operation: "get" } }, evaluate)
    ).resolves.toEqual({ allowed: true, hideAs: 404 });
    expect(evaluate).not.toHaveBeenCalled();

    await expect(
      evaluateRequestRouteGates(gated, { route: { method: "GET", path: "/", operation: "list" } }, evaluate)
    ).resolves.toEqual({ allowed: false, hideAs: 404 });
    expect(evaluate).toHaveBeenCalledTimes(1);
  });

  it("applies the extension hook on class and member targets without throwing", () => {
    expect(() => applyRouteGateExtension(GatedController)).not.toThrow();
    const descriptor = Object.getOwnPropertyDescriptor(
      GatedController.prototype,
      "list"
    );
    expect(() =>
      applyRouteGateExtension(GatedController.prototype, "list", descriptor, "alpha")
    ).not.toThrow();
  });

  it("does not add a gates field to ServerRoute", () => {
    const route = new ServerRoute({ method: "GET", path: "/health" });
    expect("gates" in route).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(route, "gates")).toBe(false);
    expect(Object.getOwnPropertyNames(ServerRoute.prototype)).not.toContain("gates");
  });
});
