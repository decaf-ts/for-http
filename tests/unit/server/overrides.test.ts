import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { jest } from "@jest/globals";
import { it } from "@decaf-ts/for-testing";
import { Adapter, Context } from "@decaf-ts/core";
import { apply, metadata, Metadata } from "@decaf-ts/decoration";
import { Model } from "@decaf-ts/decorator-validation";
import { logParameterRegistry } from "@decaf-ts/logging";
import {
  flavoursToTransform,
  installForHttp,
  registerHttpLogParams,
  registerRamTransformer,
  requestToContextTransformer,
  RamTransformer,
  toResponse,
  transformerFor,
  uninstallForHttp,
} from "../../../src/server";
import { hook } from "../../../src/server/hooks/decorators";
import { HookKey } from "../../../src/server/hooks/constants";
import { modelHooks } from "../../../src/server/hooks/introspection";
import { PACKAGE_NAME, VERSION } from "../../../src/version";

const PACKAGE_ROOT = resolve(
  process.env.npm_package_json
    ? resolve(process.env.npm_package_json, "..")
    : process.cwd()
);

type ModuleKind = "esm" | "cjs";

function freshServerPrelude(kind: ModuleKind): string {
  if (kind === "esm") {
    return [
      'import { Metadata } from "@decaf-ts/decoration";',
      'import { logParameterRegistry } from "@decaf-ts/logging";',
      'import { Adapter, Context } from "@decaf-ts/core";',
      'import { Model } from "@decaf-ts/decorator-validation";',
      'import { PACKAGE_NAME, VERSION } from "./lib/esm/version.js";',
      'import * as mod from "./lib/esm/server/index.js";',
    ].join("\n");
  }
  return [
    'const { Metadata } = require("@decaf-ts/decoration");',
    'const { logParameterRegistry } = require("@decaf-ts/logging");',
    'const { Adapter, Context } = require("@decaf-ts/core");',
    'const { Model } = require("@decaf-ts/decorator-validation");',
    'const { PACKAGE_NAME, VERSION } = require("./lib/cjs/version.cjs");',
    'const mod = require("./lib/cjs/server/index.cjs");',
  ].join("\n");
}

function runFreshServerProcess(kind: ModuleKind, body: string): any {
  const script = [freshServerPrelude(kind), body].join("\n");
  const args =
    kind === "esm" ? ["--input-type=module", "-e", script] : ["-e", script];
  const output = execFileSync(process.execPath, args, {
    cwd: PACKAGE_ROOT,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  const line = output
    .split("\n")
    .find((entry) => entry.startsWith("__RESULT__"));
  if (!line) throw new Error(`Fresh process produced no result: ${output}`);
  return JSON.parse(line.slice("__RESULT__".length));
}

describe("for-http/server explicit install contract", () => {
  afterEach(() => {
    uninstallForHttp();
  });

  it("leaves augmented statics and prototype unset without explicit install", () => {
    uninstallForHttp();
    expect((Adapter as any).transformerFor).toBeUndefined();
    expect((Adapter as any).flavoursToTransform).toBeUndefined();
    expect((Context as any).prototype.toResponse).toBeUndefined();
    expect((Model as any).hooks).toBeUndefined();
  });

  it("exposes free transformer functions without install after explicit registration", () => {
    uninstallForHttp();
    registerRamTransformer();
    registerRamTransformer();
    expect(flavoursToTransform()).toContain("ram");
    expect(transformerFor("ram")).toBe(RamTransformer);
    expect(transformerFor("missing-flavour")).toBeUndefined();
    expect(transformerFor({ alias: "ram" })).toBe(RamTransformer);
    expect((Adapter as any).transformerFor).toBeUndefined();
    expect((Adapter as any).flavoursToTransform).toBeUndefined();
  });

  it("exposes free modelHooks without install", () => {
    uninstallForHttp();
    class FreeHooksModel extends Model {}
    Metadata.set(HookKey, FreeHooksModel.name, Metadata.constr(FreeHooksModel));
    apply(
      metadata(HookKey, { topics: ["freehooksmodel.created"] })
    )(FreeHooksModel);
    class UnhookedModel extends Model {}

    expect(modelHooks(FreeHooksModel)).toEqual(["freehooksmodel.created"]);
    expect(modelHooks(new FreeHooksModel() as any)).toEqual([
      "freehooksmodel.created",
    ]);
    expect(modelHooks(FreeHooksModel, true)).toEqual([
      "freehooksmodel.created",
      "freehooksmodel.*",
    ]);
    expect(modelHooks(UnhookedModel)).toEqual([]);
    expect((Model as any).hooks).toBeUndefined();
  });

  it("exposes free toResponse without install and stamps x-pending-task only when pending", () => {
    uninstallForHttp();
    const pending = { id: "task-1" };
    const res = { header: jest.fn() };

    const returned = toResponse({ pending: () => pending } as any, res);

    expect(returned).toBe(res);
    expect(res.header).toHaveBeenCalledTimes(1);
    expect(res.header).toHaveBeenCalledWith(
      "x-pending-task",
      JSON.stringify(pending)
    );

    const untouched = { header: jest.fn() };
    const returnedUntouched = toResponse(
      { pending: () => undefined } as any,
      untouched
    );
    expect(returnedUntouched).toBe(untouched);
    expect(untouched.header).not.toHaveBeenCalled();
    expect((Context as any).prototype.toResponse).toBeUndefined();
  });

  it("is defensive for null/undefined responses and missing or non-function header", () => {
    uninstallForHttp();
    const pending = { id: "task-2" };
    const ctx = { pending: () => pending };

    expect(toResponse(ctx as any, null)).toBeNull();
    expect(toResponse(ctx as any, undefined)).toBeUndefined();

    const noHeader: Record<string, unknown> = {};
    expect(toResponse(ctx as any, noHeader)).toBe(noHeader);

    const nonFunctionHeader = { header: "not-a-function" };
    expect(toResponse(ctx as any, nonFunctionHeader)).toBe(nonFunctionHeader);
  });

  it("installs Adapter, Context and Model statics idempotently and removes them on uninstall", () => {
    uninstallForHttp();
    const first = installForHttp();
    const second = installForHttp();
    expect(second).toBe(first);
    expect(typeof (Adapter as any).transformerFor).toBe("function");
    expect(typeof (Adapter as any).flavoursToTransform).toBe("function");
    expect(typeof (Context as any).prototype.toResponse).toBe("function");
    expect(typeof (Model as any).hooks).toBe("function");
    expect(Metadata.libraries()[PACKAGE_NAME]).toBe(VERSION);
    expect(logParameterRegistry.get("ip")).toBeDefined();
    expect(logParameterRegistry.get("sessionId")).toBeDefined();
    expect(logParameterRegistry.get("sessionType")).toBeDefined();

    expect((Adapter as any).flavoursToTransform()).toContain("ram");
    expect((Adapter as any).transformerFor("ram")).toBe(RamTransformer);
    expect((Adapter as any).transformerFor("missing-flavour")).toBeUndefined();
    expect((Adapter as any).transformerFor({ alias: "ram" })).toBe(
      RamTransformer
    );

    const pending = { id: "task-3" };
    const res = { header: jest.fn() };
    const toResponseProto = (Context as any).prototype.toResponse as (
      this: any,
      res: any
    ) => any;
    expect(toResponseProto.call({ pending: () => pending }, res)).toBe(res);
    expect(res.header).toHaveBeenCalledWith(
      "x-pending-task",
      JSON.stringify(pending)
    );

    uninstallForHttp();
    expect((Adapter as any).transformerFor).toBeUndefined();
    expect((Adapter as any).flavoursToTransform).toBeUndefined();
    expect((Context as any).prototype.toResponse).toBeUndefined();
    expect((Model as any).hooks).toBeUndefined();
    expect(Metadata.libraries()[PACKAGE_NAME]).toBe(VERSION);
    expect(logParameterRegistry.get("ip")).toBeDefined();
  });

  it("registers the HTTP log parameters idempotently", () => {
    uninstallForHttp();
    registerHttpLogParams();
    registerHttpLogParams();
    expect(logParameterRegistry.get("ip")).toBeDefined();
    expect(logParameterRegistry.get("sessionId")).toBeDefined();
    expect(logParameterRegistry.get("sessionType")).toBeDefined();
    expect((Adapter as any).transformerFor).toBeUndefined();
  });

  it("triggers install from the hook decorator", () => {
    uninstallForHttp();
    class DecoratedHookModel extends Model {}
    hook()(DecoratedHookModel);

    expect(typeof (Model as any).hooks).toBe("function");
    expect(typeof (Adapter as any).transformerFor).toBe("function");
    expect(typeof (Adapter as any).flavoursToTransform).toBe("function");
    expect(typeof (Context as any).prototype.toResponse).toBe("function");
    expect((Model as any).hooks(DecoratedHookModel, true)).toContain(
      "decoratedhookmodel.*"
    );
  });

  it("triggers install from the requestToContextTransformer decorator and registers the flavour", () => {
    uninstallForHttp();
    class MatrixTransformer {}
    requestToContextTransformer("unit-explicit-flavour")(MatrixTransformer);

    expect(typeof (Adapter as any).transformerFor).toBe("function");
    expect(typeof (Adapter as any).flavoursToTransform).toBe("function");
    expect((Adapter as any).flavoursToTransform()).toContain(
      "unit-explicit-flavour"
    );
    expect((Adapter as any).transformerFor("unit-explicit-flavour")).toBe(
      MatrixTransformer
    );
  });

  for (const kind of ["esm", "cjs"] as const) {
    it(`import leaves ram transformer, log params, version and statics unregistered; installForHttp registers them (${kind})`, () => {
      const result = runFreshServerProcess(
        kind,
        `
const statics = () => ({
  transformerFor: typeof Adapter.transformerFor,
  flavoursToTransform: typeof Adapter.flavoursToTransform,
  toResponse: typeof Context.prototype.toResponse,
  hooks: typeof Model.hooks,
});
const registered = () => ({
  ramName: mod.transformerFor("ram")?.name ?? null,
  flavours: mod.flavoursToTransform() ?? null,
  ip: !!logParameterRegistry.get("ip"),
  sessionId: !!logParameterRegistry.get("sessionId"),
  sessionType: !!logParameterRegistry.get("sessionType"),
  version: Metadata.libraries()[PACKAGE_NAME] ?? null,
});
const before = { statics: statics(), registered: registered() };
const first = mod.installForHttp();
const second = mod.installForHttp();
const installed = {
  sameHandle: first === second,
  statics: statics(),
  registered: registered(),
};
mod.uninstallForHttp();
const afterUninstall = { statics: statics(), registered: registered() };
console.log("__RESULT__" + JSON.stringify({
  before,
  installed,
  afterUninstall,
  exports: {
    installForHttp: typeof mod.installForHttp,
    uninstallForHttp: typeof mod.uninstallForHttp,
    registerHttpLogParams: typeof mod.registerHttpLogParams,
    registerRamTransformer: typeof mod.registerRamTransformer,
    ramTransformer: typeof mod.RamTransformer,
  },
  version: VERSION,
  packageName: PACKAGE_NAME,
}));
`
      );
      expect(result.exports).toEqual({
        installForHttp: "function",
        uninstallForHttp: "function",
        registerHttpLogParams: "function",
        registerRamTransformer: "function",
        ramTransformer: "function",
      });
      expect(result.before).toEqual({
        statics: {
          transformerFor: "undefined",
          flavoursToTransform: "undefined",
          toResponse: "undefined",
          hooks: "undefined",
        },
        registered: {
          ramName: null,
          flavours: null,
          ip: false,
          sessionId: false,
          sessionType: false,
          version: null,
        },
      });
      expect(result.installed).toEqual({
        sameHandle: true,
        statics: {
          transformerFor: "function",
          flavoursToTransform: "function",
          toResponse: "function",
          hooks: "function",
        },
        registered: {
          ramName: "RamTransformer",
          flavours: ["ram"],
          ip: true,
          sessionId: true,
          sessionType: true,
          version: result.version,
        },
      });
      expect(result.installed.registered.version).toBe(result.version);
      expect(result.afterUninstall).toEqual({
        statics: {
          transformerFor: "undefined",
          flavoursToTransform: "undefined",
          toResponse: "undefined",
          hooks: "undefined",
        },
        registered: {
          ramName: "RamTransformer",
          flavours: expect.arrayContaining(["ram"]),
          ip: true,
          sessionId: true,
          sessionType: true,
          version: result.version,
        },
      });
    });
  }
});
