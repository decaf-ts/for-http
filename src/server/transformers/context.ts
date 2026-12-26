import { Metadata, metadata } from "@decaf-ts/decoration";
import { installForHttp } from "../extensions";

/**
 * @description Base contract for request-to-context transformers
 * @summary Transforms an incoming transport request into the overrides merged into the active persistence context.
 * @abstract
 * @template C The transport request/context type.
 * @memberOf module:for-http/server
 */
export abstract class RequestToContextTransformer<C = any> {
  abstract from(ctx: C, ...args: any[]): Promise<any>;
}

/**
 * @description Registers a request-to-context transformer for an adapter flavour
 * @summary Stores the transformer in the shared `transformers` metadata registry and, when a constructor is supplied, also decorates it with the same metadata.
 * @param {string} flavour - The adapter flavour alias the transformer serves.
 * @param {any} original - The transformer constructor or instance to register.
 * @returns {any} The decorated transformer constructor or the original instance.
 * @function registerRequestToContextTransformer
 * @memberOf module:for-http/server
 */
export function registerRequestToContextTransformer(
  flavour: string,
  original: any
) {
  Metadata.set("transformers", flavour, original);
  if (typeof original === "function")
    return metadata("transformers", flavour)(original);
  return original;
}

/**
 * @description Creates a decorator that registers a request-to-context transformer
 * @summary Installs the for-http server extension and returns a decorator that registers its target under the given adapter flavour.
 * @param {string} flavour - The adapter flavour alias to bind.
 * @returns {function(any): any} A decorator registering the decorated transformer.
 * @function requestToContextTransformer
 * @memberOf module:for-http/server
 */
export function requestToContextTransformer(flavour: string) {
  return function requestToContextTransformer(original: any) {
    installForHttp();
    return registerRequestToContextTransformer(flavour, original);
  };
}
