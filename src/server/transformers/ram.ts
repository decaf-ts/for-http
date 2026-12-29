/**
 * @description RAM adapter request-to-context transformer registration
 * @summary Defines {@link RamTransformer} and registers it for the `ram`
 * adapter flavour at import time through `requestToContextTransformer`. The
 * registration is part of the restored import-time static contract; no separate
 * setup step is required.
 * @memberOf module:for-http
 */
import {
  RequestToContextTransformer,
  requestToContextTransformer,
} from "./context";

/**
 * Translates auth-populated context fields into RamAdapter-specific keys.
 *
 * Reads `user` from the context (set by the auth handler's `bindToContext`)
 * and maps it to `UUID` — the key RamAdapter's `@createdBy` / `@updatedBy`
 * handlers read. When no `user` is present it returns empty overrides.
 * @class RamTransformer
 * @implements {RequestToContextTransformer<any>}
 * @memberOf module:for-http
 */
export class RamTransformer implements RequestToContextTransformer<any> {
  constructor() {}

  /**
   * @description Builds the RamAdapter context overrides from an incoming context
   * @summary Reads the auth `user` value and maps it to the `UUID` field; returns
   * an empty override object when no user is present.
   * @param {any} ctx - The request context populated by the auth handler.
   * @returns {Promise<any>} A promise resolving to the RamAdapter context overrides.
   * @function from
   * @memberOf module:for-http
   */
  async from(ctx: any): Promise<any> {
    const user = ctx.getOrUndefined?.("user");
    if (!user) {
      return { overrides: {} };
    }
    return { UUID: user, overrides: {} };
  }
}

/**
 * @description Registers {@link RamTransformer} for the `ram` flavour at import time
 * @summary Invokes `requestToContextTransformer("ram")` to store the transformer
 * in the shared `Metadata` transformers registry so
 * `Adapter.transformerFor("ram")` resolves it on import.
 * @memberOf module:for-http
 */
// @requestToContextTransformer("ram")
requestToContextTransformer("ram")(RamTransformer);
