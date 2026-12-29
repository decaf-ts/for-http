import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { it } from "@decaf-ts/for-testing";
import { Metadata } from "@decaf-ts/decoration";
import { Model } from "@decaf-ts/decorator-validation";
import { Adapter, Context } from "@decaf-ts/core";
import { logParameterRegistry } from "@decaf-ts/logging";
import * as rootEntry from "../../src";
import * as serverEntry from "../../src/server";
import * as hooksEntry from "../../src/server/hooks";
import { RamTransformer } from "../../src/server";

const PACKAGE_ROOT = resolve(__dirname, "../..");
const PACKAGE_VERSION = JSON.parse(
  readFileSync(resolve(PACKAGE_ROOT, "package.json"), "utf8")
).version as string;

const ROOT_REMOVED_EXPORTS = [
  "installForHttp",
  "uninstallForHttp",
  "FOR_HTTP_EXTENSION",
] as const;

const SERVER_REMOVED_EXPORTS = [
  "installForHttp",
  "uninstallForHttp",
  "FOR_HTTP_EXTENSION",
  "transformerFor",
  "flavoursToTransform",
  "toResponse",
  "contextToResponse",
  "modelHooks",
] as const;

const HOOKS_REMOVED_EXPORTS = [
  "installForHttp",
  "uninstallForHttp",
  "FOR_HTTP_EXTENSION",
  "modelHooks",
] as const;

const REQUIRED_SIDE_EFFECTS = [
  "./lib/esm/index.js",
  "./lib/cjs/index.cjs",
  "./lib/esm/server/index.js",
  "./lib/cjs/server/index.cjs",
  "./lib/esm/server/overrides.js",
  "./lib/cjs/server/overrides.cjs",
  "./lib/esm/server/hooks/index.js",
  "./lib/cjs/server/hooks/index.cjs",
  "./lib/esm/server/hooks/overrides/overrides.js",
  "./lib/cjs/server/hooks/overrides/overrides.cjs",
  "./lib/esm/server/transformers/ram.js",
  "./lib/cjs/server/transformers/ram.cjs",
  "./lib/esm/server/logging/params.js",
  "./lib/cjs/server/logging/params.cjs",
  "./lib/esm/server/gates.js",
  "./lib/cjs/server/gates.cjs",
];

type ModuleKind = "esm" | "cjs";

function probeScript(moduleKind: ModuleKind, header: string[], body: string) {
  return [...header, body].join("\n");
}

function runFreshProcess(moduleKind: ModuleKind, script: string): any {
  const args =
    moduleKind === "esm"
      ? ["--input-type=module", "-e", script]
      : ["-e", script];
  const output = execFileSync(process.execPath, args, {
    cwd: PACKAGE_ROOT,
    encoding: "utf8",
  });
  return JSON.parse(output.trim());
}

function absolute(kind: ModuleKind, relative: string): string {
  const file = resolve(
    PACKAGE_ROOT,
    kind === "esm"
      ? relative.replace(/\.cjs$/, ".js")
      : relative.replace(/\.js$/, ".cjs")
  );
  return kind === "esm" ? pathToFileURL(file).href : file;
}

function freshRootProbe(moduleKind: ModuleKind) {
  const header =
    moduleKind === "esm"
      ? [
          'import { Metadata } from "@decaf-ts/decoration";',
          'import { Model } from "@decaf-ts/decorator-validation";',
          'import { Adapter, Context } from "@decaf-ts/core";',
          `import * as mod from ${JSON.stringify(absolute(moduleKind, "lib/esm/index.js"))};`,
        ]
      : [
          'const { Metadata } = require("@decaf-ts/decoration");',
          'const { Model } = require("@decaf-ts/decorator-validation");',
          'const { Adapter, Context } = require("@decaf-ts/core");',
          `const mod = require(${JSON.stringify(absolute(moduleKind, "lib/cjs/index.cjs"))});`,
        ];
  return runFreshProcess(
    moduleKind,
    probeScript(
      moduleKind,
      header,
      `
console.log(JSON.stringify({
  packageName: mod.PACKAGE_NAME,
  version: mod.VERSION,
  library: Metadata.libraries()[mod.PACKAGE_NAME] ?? null,
  exports: Object.fromEntries(${JSON.stringify(ROOT_REMOVED_EXPORTS)}.map((name) => [name, typeof mod[name]])),
  serverStaticsFromRoot: {
    modelHooks: typeof Model.hooks,
    transformerFor: typeof Adapter.transformerFor,
    flavoursToTransform: typeof Adapter.flavoursToTransform,
    toResponse: typeof Context.prototype.toResponse,
  },
}));
`
    )
  );
}

function freshServerProbe(moduleKind: ModuleKind) {
  const header =
    moduleKind === "esm"
      ? [
          'import { Metadata } from "@decaf-ts/decoration";',
          'import { Model } from "@decaf-ts/decorator-validation";',
          'import { Adapter, Context } from "@decaf-ts/core";',
          'import { logParameterRegistry } from "@decaf-ts/logging";',
        ]
      : [
          'const { Metadata } = require("@decaf-ts/decoration");',
          'const { Model } = require("@decaf-ts/decorator-validation");',
          'const { Adapter, Context } = require("@decaf-ts/core");',
          'const { logParameterRegistry } = require("@decaf-ts/logging");',
        ];
  return runFreshProcess(
    moduleKind,
    probeScript(
      moduleKind,
      header,
      `
const serverMod = ${
        moduleKind === "esm"
          ? `await import(${JSON.stringify(absolute(moduleKind, "lib/esm/server/index.js"))})`
          : `require(${JSON.stringify(absolute(moduleKind, "lib/cjs/server/index.cjs"))})`
      };
const serverOnlyHooks = typeof Model.hooks;
const hooksMod = ${
        moduleKind === "esm"
          ? `await import(${JSON.stringify(absolute(moduleKind, "lib/esm/server/hooks/index.js"))})`
          : `require(${JSON.stringify(absolute(moduleKind, "lib/cjs/server/hooks/index.cjs"))})`
      };
const flavours = Adapter.flavoursToTransform();
const headerCalls = {};
const pending = { id: "task-1" };
const res = { header: (key, value) => { headerCalls[key] = value; } };
const returned = Context.prototype.toResponse.call({ pending: () => pending }, res);
const untouchedCalls = {};
const untouched = { header: (key, value) => { untouchedCalls[key] = value; } };
const returnedUntouched = Context.prototype.toResponse.call({ pending: () => undefined }, untouched);

class WebhookProbeModel {}
hooksMod.hook()(WebhookProbeModel);

console.log(JSON.stringify({
  serverExports: Object.fromEntries(${JSON.stringify(SERVER_REMOVED_EXPORTS)}.map((name) => [name, typeof serverMod[name]])),
  hooksExports: Object.fromEntries(${JSON.stringify(HOOKS_REMOVED_EXPORTS)}.map((name) => [name, typeof hooksMod[name]])),
  serverOnlyHooks,
  statics: {
    transformerFor: typeof Adapter.transformerFor,
    flavoursToTransform: typeof Adapter.flavoursToTransform,
    toResponse: typeof Context.prototype.toResponse,
    modelHooks: typeof Model.hooks,
  },
  flavours,
  ramTransformer: Adapter.transformerFor("ram") === serverMod.RamTransformer,
  missingFlavour: Adapter.transformerFor("missing-flavour") ?? null,
  toResponse: {
    returnedSame: returned === res,
    headerCalls,
    untouchedReturnedSame: returnedUntouched === untouched,
    untouchedCalls,
  },
  logKeys: logParameterRegistry.keys().filter((key) => ["ip", "sessionId", "sessionType"].includes(key)).sort(),
  modelHooks: {
    topics: Model.hooks(WebhookProbeModel),
    wildcard: Model.hooks(WebhookProbeModel, true),
  },
}));
`
    )
  );
}

describe("for-http import-time contract", () => {
  it("registers the library on root import and removes install/free-function exports", () => {
    expect(Metadata.libraries()[rootEntry.PACKAGE_NAME]).toBe(
      rootEntry.VERSION
    );
    for (const name of ROOT_REMOVED_EXPORTS) {
      expect((rootEntry as any)[name]).toBeUndefined();
    }
  });

  it("installs server overrides, ram transformer, logging params and hooks statics at import time", () => {
    for (const name of SERVER_REMOVED_EXPORTS) {
      expect((serverEntry as any)[name]).toBeUndefined();
    }
    for (const name of HOOKS_REMOVED_EXPORTS) {
      expect((hooksEntry as any)[name]).toBeUndefined();
    }
    expect(typeof (Adapter as any).transformerFor).toBe("function");
    expect(typeof (Adapter as any).flavoursToTransform).toBe("function");
    expect(typeof (Context as any).prototype.toResponse).toBe("function");
    expect(typeof (Model as any).hooks).toBe("function");
    expect((Adapter as any).flavoursToTransform()).toContain("ram");
    expect((Adapter as any).transformerFor("ram")).toBe(RamTransformer);
    for (const key of ["ip", "sessionId", "sessionType"]) {
      expect(logParameterRegistry.keys()).toContain(key);
    }
  });

  it("deletes the removed extension and introspection source files", () => {
    for (const relative of [
      "src/server/extensions.ts",
      "src/server/introspection.ts",
      "src/server/hooks/introspection.ts",
    ]) {
      expect(existsSync(resolve(PACKAGE_ROOT, relative))).toBe(false);
    }
  });

  it("declares truthful sideEffects entries backed by source", () => {
    const pkg = JSON.parse(
      readFileSync(resolve(PACKAGE_ROOT, "package.json"), "utf8")
    );
    expect(Array.isArray(pkg.sideEffects)).toBe(true);
    const sideEffects: string[] = pkg.sideEffects;
    for (const expected of REQUIRED_SIDE_EFFECTS) {
      expect(sideEffects).toContain(expected);
    }
    for (const entryPath of sideEffects) {
      const rel = entryPath.replace(/^\.\/lib\/(esm|cjs)\//, "");
      const sourceBase = rel.replace(/\.(js|cjs)$/, "");
      expect(
        [`src/${sourceBase}.ts`, `src/${sourceBase}/index.ts`].some((p) =>
          existsSync(resolve(PACKAGE_ROOT, p))
        )
      ).toBe(true);
    }
  });

  for (const moduleKind of ["esm", "cjs"] as const) {
    it(`registers the library from a fresh ${moduleKind} root import`, () => {
      const result = freshRootProbe(moduleKind);
      expect(result.packageName).toBe("@decaf-ts/for-http");
      expect(result.version).toBe(PACKAGE_VERSION);
      expect(result.library).toBe(result.version);
      for (const name of ROOT_REMOVED_EXPORTS) {
        expect(result.exports[name]).toBe("undefined");
      }
      expect(result.serverStaticsFromRoot).toEqual({
        modelHooks: "undefined",
        transformerFor: "undefined",
        flavoursToTransform: "undefined",
        toResponse: "undefined",
      });
    });

    it(`wires server/hooks statics and removes free helpers on a fresh ${moduleKind} import`, () => {
      const result = freshServerProbe(moduleKind);
      for (const name of SERVER_REMOVED_EXPORTS) {
        expect(result.serverExports[name]).toBe("undefined");
      }
      for (const name of HOOKS_REMOVED_EXPORTS) {
        expect(result.hooksExports[name]).toBe("undefined");
      }
      expect(result.serverOnlyHooks).toBe("undefined");
      expect(result.statics).toEqual({
        transformerFor: "function",
        flavoursToTransform: "function",
        toResponse: "function",
        modelHooks: "function",
      });
      expect(result.flavours).toContain("ram");
      expect(result.ramTransformer).toBe(true);
      expect(result.missingFlavour).toBeNull();
      expect(result.toResponse).toEqual({
        returnedSame: true,
        headerCalls: { "x-pending-task": JSON.stringify({ id: "task-1" }) },
        untouchedReturnedSame: true,
        untouchedCalls: {},
      });
      expect(result.logKeys).toEqual(["ip", "sessionId", "sessionType"]);
      expect(result.modelHooks).toEqual({
        topics: [
          "webhookprobemodel.created",
          "webhookprobemodel.updated",
          "webhookprobemodel.deleted",
        ],
        wildcard: [
          "webhookprobemodel.created",
          "webhookprobemodel.updated",
          "webhookprobemodel.deleted",
          "webhookprobemodel.*",
        ],
      });
    });
  }
});
