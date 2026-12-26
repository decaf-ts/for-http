import { Constructor, Metadata } from "@decaf-ts/decoration";
import { Adapter, Context, ContextOf } from "@decaf-ts/core";
import type { RequestToContextTransformer } from "./transformers/context";

/**
 * @description Resolves the request-to-context transformer for an adapter flavour
 * @summary Looks up the transformer registered under the adapter alias (or the supplied alias string) in the shared transformers metadata registry.
 * @template A The adapter type.
 * @param {A | string} adapter - The adapter instance or its flavour alias.
 * @returns {any} The registered transformer constructor or instance.
 * @function transformerFor
 * @memberOf module:for-http/server
 */
export function transformerFor<A extends Adapter<any, any, any, any>>(
  adapter: A | string
):
  | Constructor<RequestToContextTransformer<ContextOf<A>>>
  | RequestToContextTransformer<ContextOf<A>> {
  const alias =
    typeof adapter === "string" ? adapter : (adapter.alias as string);
  return Metadata["innerGet"](Symbol.for("transformers"), alias);
}

/**
 * @description Lists adapter flavours with a registered request-to-context transformer
 * @summary Reads the keys of the shared transformers metadata registry.
 * @returns {string[] | undefined} The registered flavour aliases, or `undefined` when none exist.
 * @function flavoursToTransform
 * @memberOf module:for-http/server
 */
export function flavoursToTransform(): string[] | undefined {
  const meta = Metadata["innerGet"](Symbol.for("transformers"));
  if (!meta) return undefined;
  return Object.keys(meta);
}

/**
 * @description Annotates an HTTP response with pending-task metadata
 * @summary When the context has pending work and the response exposes a `header` function, writes the serialized pending payload to the `x-pending-task` header and returns the response unchanged.
 * @template RES The response type.
 * @param {Context} ctx - The active request context.
 * @param {RES} res - The response object to annotate.
 * @returns {RES} The same response object.
 * @function toResponse
 * @memberOf module:for-http/server
 */
export function toResponse<RES = any>(ctx: Context, res: RES): RES {
  const pending = ctx.pending();
  if (pending && res && typeof (res as any).header === "function")
    (res as any).header("x-pending-task", JSON.stringify(pending));
  return res;
}

/**
 * @description Context-bound wrapper for {@link toResponse}
 * @summary Delegates to {@link toResponse} using the current context as the receiver.
 * @template RES The response type.
 * @param {RES} res - The response object to annotate.
 * @returns {RES} The same response object.
 * @function contextToResponse
 * @memberOf module:for-http/server
 */
export function contextToResponse<RES = any>(this: Context, res: RES): RES {
  return toResponse(this, res);
}
