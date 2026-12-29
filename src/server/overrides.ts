/**
 * @description Static server override module for `@decaf-ts/for-http/server`
 * @summary Applies the `Adapter.transformerFor`,
 * `Adapter.flavoursToTransform`, and defensive `Context.prototype.toResponse`
 * overrides directly at import time. This module is the single owner of these
 * static assignments for the HTTP server and for the Nest and Express
 * integrations. Importing `@decaf-ts/for-http/server` (an entry declared in
 * `package.json#sideEffects`) runs these assignments.
 * @memberOf module:for-http
 */
import { Constructor, Metadata } from "@decaf-ts/decoration";
import { Adapter, Context, ContextOf } from "@decaf-ts/core";
import type { RequestToContextTransformer } from "./transformers/context";

declare module "@decaf-ts/core" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  export namespace Adapter {
    /**
     * @description Resolves the request-to-context transformer for an adapter flavour.
     * @summary Looks up the transformer registered under the adapter alias (or
     * the given alias string) in the shared `transformers` metadata registry
     * populated by `requestToContextTransformer`. This module is the single
     * owner of the `Adapter.transformerFor`, `Adapter.flavoursToTransform`,
     * and defensive `Context.prototype.toResponse` overrides; `@decaf-ts/for-nest`
     * and `@decaf-ts/for-express` rely on it through `@decaf-ts/for-http/server`.
     * @template A The adapter type whose context type parameterizes the transformer.
     * @param {A | string} adapter - The adapter instance or its flavour alias.
     * @returns {Constructor<RequestToContextTransformer<ContextOf<A>>> | RequestToContextTransformer<ContextOf<A>>} The registered transformer constructor or instance; may be `undefined` when no transformer is registered for the alias.
     * @function transformerFor
     * @memberOf module:for-http
     */
    function transformerFor<A extends Adapter<any, any, any, any>>(
      adapter: A | string
    ):
      | Constructor<RequestToContextTransformer<ContextOf<A>>>
      | RequestToContextTransformer<ContextOf<A>>;

    /**
     * @description Lists the adapter flavours that have a request-to-context transformer.
     * @summary Reads the keys of the shared `transformers` metadata registry.
     * @returns {string[] | undefined} The registered flavour aliases, or `undefined` when no transformer has been registered.
     * @function flavoursToTransform
     * @memberOf module:for-http
     */
    function flavoursToTransform(): string[] | undefined;
  }

  export interface Context {
    /**
     * @description Appends pending-task metadata to an HTTP response.
     * @summary When the context has pending work, writes the serialized pending
     * payload to the `x-pending-task` response header and returns the response
     * unchanged. Guards `res.header` so non-Express response objects pass
     * through untouched.
     * @template RES The response object type.
     * @param {RES} res - The response object to annotate; must expose a `header` function to receive the pending-task header.
     * @returns {RES} The same response object.
     */
    toResponse<RES = any>(res: RES): RES;
  }
}

/**
 * @description Implementation of the `Adapter.transformerFor` augmentation.
 * @summary Resolves the `RequestToContextTransformer` registered for an adapter
 * flavour by reading the flavour-keyed `transformers` bucket of the Decaf
 * `Metadata` registry, the same bucket written by
 * `requestToContextTransformer` in `@decaf-ts/for-http/server`. Bound to
 * `Adapter` so it can be called as `Adapter.transformerFor(...)`. This module
 * is the single owner of the override; `@decaf-ts/for-nest` and
 * `@decaf-ts/for-express` consume it through `@decaf-ts/for-http/server`
 * instead of redefining the static.
 * @template A The adapter type whose request context type is derived via `ContextOf`.
 * @param {A | string} adapter - The adapter instance, or its flavour alias string.
 * @returns {Constructor<RequestToContextTransformer<ContextOf<A>>> | RequestToContextTransformer<ContextOf<A>>} The transformer constructor (or instance) registered for the flavour.
 * @function Adapter.transformerFor
 * @memberOf module:for-http
 */
(Adapter as any).transformerFor = function toContextFlags<
  A extends Adapter<any, any, any, any>,
>(
  adapter: A | string
):
  | Constructor<RequestToContextTransformer<ContextOf<A>>>
  | RequestToContextTransformer<ContextOf<A>> {
  const alias =
    typeof adapter === "string" ? adapter : (adapter.alias as string);
  return Metadata["innerGet"](Symbol.for("transformers"), alias);
}.bind(Adapter);

/**
 * @description Implementation of the `Adapter.flavoursToTransform` augmentation.
 * @summary Lists the adapter flavours that have a request-to-context
 * transformer registered by reading the flavour keys of the `transformers`
 * bucket in the Decaf `Metadata` registry, bound to `Adapter`. Owned by
 * `@decaf-ts/for-http/server` and shared by the Nest and Express integrations.
 * @returns {string[] | undefined} The registered flavour aliases, or `undefined` when no transformer has been registered.
 * @function Adapter.flavoursToTransform
 * @memberOf module:for-http
 */
(Adapter as any).flavoursToTransform = function requestTransformers():
  | string[]
  | undefined {
  const meta = Metadata["innerGet"](Symbol.for("transformers"));
  if (!meta) return undefined;
  return Object.keys(meta);
}.bind(Adapter);

/**
 * @description Defensive `Context.prototype.toResponse` override.
 * @summary When the context has pending tasks (from `Context.pending()`), stamps
 * them as JSON onto the `x-pending-task` response header and returns the
 * response unchanged. Unlike former platform-specific overrides, it checks
 * that the response exposes a `header` function before writing. Owned by
 * `@decaf-ts/for-http/server`; the Express request context retains its own
 * `DecafRequestContext.toResponse` override.
 * @template RES The response type.
 * @param {RES} res - The response object to decorate.
 * @returns {RES} The same response, carrying an `x-pending-task` header when pending tasks exist.
 * @function Context.prototype.toResponse
 * @memberOf module:for-http
 */
(Context as any).prototype.toResponse = function toResponse<RES = any>(
  this: Context,
  res: RES
): RES {
  const pending = this.pending();
  if (pending && res && typeof (res as any).header === "function")
    (res as any).header("x-pending-task", JSON.stringify(pending));
  return res;
};
