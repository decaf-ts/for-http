/**
 * @module for-http/server/gates
 * @description Inert, framework-neutral route-gate vocabulary shared by HTTP
 * adapters and feature-flag integrations.
 * @summary This module defines the metadata shape, append/read helpers, and
 * evaluation helpers for route gates. It carries no framework logic, no
 * `ServerRoute` field, and no controller/route builder changes; adapters
 * attach enforcement (Nest guards, Express middleware) and supply the gate
 * evaluator for their own flag/provider stack.
 */
import { Decoration, Metadata } from "@decaf-ts/decoration";
import { InternalError } from "@decaf-ts/db-decorators";

/** The phase in which a route gate is evaluated. */
export type RouteGatePhase = "bootstrap" | "request";

/** Where a route gate originated. */
export type RouteGateSource = "model" | "controller" | "method" | "repository";

/**
 * @description The metadata payload stored for a route gate.
 * @summary Keys are feature-flag / rule keys. `match` combines multiple keys;
 * `phase` decides bootstrap vs per-request evaluation; `operations` optionally
 * limits the gate to specific route operations.
 */
export interface RouteGateMetadata {
  keys: string[];
  match: "any" | "all";
  phase: RouteGatePhase;
  hideAs: 403 | 404;
  operations?: string[];
  source: RouteGateSource;
}

/** The runtime context handed to a route-gate evaluator. */
export interface RouteGateContext {
  phase: RouteGatePhase;
  controller?: object;
  method?: string;
  route?: { method: string; path: string; operation?: string };
  request?: unknown;
  response?: unknown;
  context?: unknown;
}

/**
 * @description Evaluates one gate against a context.
 * @summary Adapters supply this function so the shared vocabulary stays free of
 * any dependency on a specific feature-flag/provider implementation.
 */
export type RouteGateEvaluator = (
  gate: RouteGateMetadata,
  context: RouteGateContext
) => boolean | Promise<boolean>;

/** Metadata key of the class-level route-gate array. */
export const ROUTE_GATE = "route-gate";
/**
 * Metadata root for member route gates.
 * @summary Deliberately distinct from {@link ROUTE_GATE}. `Metadata` treats a
 * dotted key as a nested path, so storing members under `route-gate.<member>`
 * would replace the class array with a nested object and break class reads.
 */
export const ROUTE_GATE_MEMBERS = "route-gate-members";
/** Stable `Decoration` extension key used by framework adapters. */
export const GATE_EXTENSION_KEY = "route-gate-extension";

function ownerOf(target: any): any {
  return typeof target === "function" ? target : target?.constructor ?? target;
}

function gateKey(propertyKey?: string | symbol): string {
  return typeof propertyKey === "undefined"
    ? Metadata.key(ROUTE_GATE)
    : Metadata.key(ROUTE_GATE_MEMBERS, propertyKey.toString());
}

/**
 * @summary Appends a route gate to a class or member target.
 * @description Writes are append-only and deduplicated by phase + keys + match,
 * so decorator application order cannot change the evaluated result.
 */
export function appendRouteGate(
  target: any,
  gate: RouteGateMetadata,
  propertyKey?: string | symbol
): void {
  const owner = ownerOf(target);
  const key = gateKey(propertyKey);
  const existing =
    (Metadata.get(owner, key) as RouteGateMetadata[] | undefined) ?? [];
  const signature = `${gate.phase}:${gate.match}:${gate.keys
    .slice()
    .sort()
    .join(",")}:${(gate.operations ?? []).slice().sort().join(",")}`;
  if (
    existing.some(
      (entry) =>
        `${entry.phase}:${entry.match}:${entry.keys
          .slice()
          .sort()
          .join(",")}:${(entry.operations ?? [])
          .slice()
          .sort()
          .join(",")}` === signature
    )
  ) {
    return;
  }
  Metadata.set(owner, key, [...existing, gate]);
}

/** Deduplicates identical gates while preserving first-seen order. */
export function dedupeRouteGates(
  gates: RouteGateMetadata[]
): RouteGateMetadata[] {
  const seen = new Set<string>();
  return gates.filter((gate) => {
    const signature = `${gate.phase}:${gate.match}:${gate.keys
      .slice()
      .sort()
      .join(",")}:${(gate.operations ?? []).slice().sort().join(",")}`;
    if (seen.has(signature)) return false;
    seen.add(signature);
    return true;
  });
}

/**
 * @summary Reads the gates registered on a class and, optionally, a member.
 * @description A member read includes the class gates too, so a method is gated
 * by both its controller/model class and its own declaration.
 */
export function routeGatesFor(
  target: any,
  propertyKey?: string | symbol
): RouteGateMetadata[] {
  const owner = ownerOf(target);
  const classGates =
    (Metadata.get(owner, gateKey()) as RouteGateMetadata[] | undefined) ?? [];
  const memberGates =
    typeof propertyKey === "undefined"
      ? []
      : ((
          Metadata.get(owner, gateKey(propertyKey)) as
            | RouteGateMetadata[]
            | undefined
        ) ?? []);
  return dedupeRouteGates([...classGates, ...memberGates]);
}

function matchesOperations(
  gate: RouteGateMetadata,
  context: RouteGateContext
): boolean {
  if (!gate.operations || gate.operations.length === 0) return true;
  const operation = context.route?.operation;
  if (!operation) return true;
  return gate.operations.includes(operation);
}

/**
 * @summary Evaluates bootstrap gates synchronously.
 * @description A Promise result is a hard error: route existence must be
 * decided before controllers/routes are generated, so a bootstrap gate cannot
 * depend on deferred I/O.
 */
export function evaluateBootstrapRouteGates(
  gates: RouteGateMetadata[],
  context: Omit<RouteGateContext, "phase">,
  evaluate: RouteGateEvaluator
): boolean {
  for (const gate of gates) {
    if (gate.phase !== "bootstrap") continue;
    if (!matchesOperations(gate, { ...context, phase: "bootstrap" })) continue;
    const result = evaluate(gate, { ...context, phase: "bootstrap" });
    if (result instanceof Promise) {
      throw new InternalError(
        `Bootstrap route gate must be synchronous; use phase "request" instead`
      );
    }
    if (!result) return false;
  }
  return true;
}

/**
 * @summary Evaluates request gates, failing closed on a throwing evaluator.
 * @returns The allow decision and the status to use when denied.
 */
export async function evaluateRequestRouteGates(
  gates: RouteGateMetadata[],
  context: Omit<RouteGateContext, "phase">,
  evaluate: RouteGateEvaluator
): Promise<{ allowed: boolean; hideAs: 403 | 404 }> {
  for (const gate of gates) {
    if (gate.phase !== "request") continue;
    const requestContext = { ...context, phase: "request" as const };
    if (!matchesOperations(gate, requestContext)) continue;
    let allowed: boolean;
    try {
      allowed = await evaluate(gate, requestContext);
    } catch {
      allowed = false;
    }
    if (!allowed) return { allowed: false, hideAs: gate.hideAs };
  }
  return { allowed: true, hideAs: 404 };
}

function routeGateExtensionBase() {
  return function routeGateExtensionDecorator() {
    return undefined;
  };
}

/**
 * @description The single stable `Decoration` extension hook for route gates.
 * @summary Framework packages extend `GATE_EXTENSION_KEY`. Invoke
 * {@link applyRouteGateExtension} with the original decorator arguments so
 * member targets preserve them for extension factories through `Decoration`.
 */
export const routeGateExtension = Decoration.for(GATE_EXTENSION_KEY)
  .define({ decorator: routeGateExtensionBase, args: [] })
  .apply();

/**
 * Applies the route-gate extension hook with the current decorator call args.
 * Class targets follow `Decoration`'s class-argument semantics; member targets
 * receive these args through the per-call decoration snapshot.
 */
export function applyRouteGateExtension(
  target: any,
  propertyKey?: string | symbol,
  descriptor?: PropertyDescriptor,
  ...decoratorArgs: unknown[]
): any {
  return Decoration.for(GATE_EXTENSION_KEY)
    .define({ decorator: routeGateExtensionBase, args: decoratorArgs })
    .apply()(target, propertyKey, descriptor);
}
