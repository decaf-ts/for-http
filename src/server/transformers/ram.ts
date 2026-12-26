import {
  RequestToContextTransformer,
  registerRequestToContextTransformer,
} from "./context";

/**
 * Translates auth-populated context fields into RamAdapter-specific keys.
 *
 * Reads `user` from the context (set by the auth handler's `bindToContext`)
 * and maps it to `UUID` — the key RamAdapter's `@createdBy` / `@updatedBy`
 * handlers read.
 */
export class RamTransformer implements RequestToContextTransformer<any> {
  constructor() {}

  async from(ctx: any): Promise<any> {
    const user = ctx.getOrUndefined?.("user");
    if (!user) {
      return { overrides: {} };
    }
    return { UUID: user, overrides: {} };
  }
}


let registered = false;

/**
 * @description Registers the built-in RAM request-to-context transformer
 * @summary Binds the `ram` flavour to {@link RamTransformer} in the transformer metadata registry. Safe to call repeatedly.
 * @returns {void}
 * @function registerRamTransformer
 * @memberOf module:for-http/server
 */
export function registerRamTransformer(): void {
  if (registered) return;
  registerRequestToContextTransformer("ram", RamTransformer);
  registered = true;
}
