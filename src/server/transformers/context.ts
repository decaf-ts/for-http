import { Metadata, metadata } from "@decaf-ts/decoration";

/**
 * @description Transformer that converts incoming HTTP requests into Decaf contexts.
 * @summary Transformer that converts incoming HTTP requests into Decaf contexts.
 */
export abstract class RequestToContextTransformer<C = any> {
  abstract from(ctx: C, ...args: any[]): Promise<any>;
}

/**
 * @description Creates a Decaf request context from an incoming HTTP request.
 * @summary Creates a Decaf request context from an incoming HTTP request.
 * @param {any} flavour - The flavour input.
 * @returns {any} The resulting value.
 */
export function requestToContextTransformer(flavour: string) {
  return function requestToContextTransformer(original: any) {
    Metadata.set("transformers", flavour, original);
    if (typeof original === "function")
      return metadata("transformers", flavour)(original);
    return original;
  };
}
