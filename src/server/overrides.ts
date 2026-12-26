import type { Constructor } from "@decaf-ts/decoration";
import type { Adapter, Context, ContextOf } from "@decaf-ts/core";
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

export {};
