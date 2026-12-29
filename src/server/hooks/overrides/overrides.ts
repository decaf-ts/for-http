/**
 * @description Static `Model.hooks` override for webhook metadata
 * @summary Assigns `Model.hooks` at import time by reading the `@hook()`
 * metadata bucket (`HookKey`) from the shared `Metadata` registry. The
 * assignment is part of the restored import-time/static contract and runs when
 * the hooks override barrel is imported; no separate setup step is required.
 * @memberOf module:for-http
 */
import { Constructor, Metadata } from "@decaf-ts/decoration";
import { Model } from "@decaf-ts/decorator-validation";
import { HookKey } from "../constants";
import { HookMetadata } from "../decorators";

/**
 * @description Lists the hook topics registered for a model
 * @summary Reads the model's `@hook()` metadata through `HookKey` and returns
 * the configured topics. When `allowWildCard` is true, appends the model's
 * lowercase wildcard topic (`<model>.*`). Returns an empty array when the model
 * has no hook metadata.
 * @template M The model type extending `Model`.
 * @param {M | Constructor<M>} m - The model instance or constructor.
 * @param {boolean} [allowWildCard=false] - Whether to append the model wildcard topic.
 * @returns {string[]} The resolved hook topics.
 * @function hooks
 * @memberOf module:for-http
 */
(Model as any).hooks = function hooks<M extends Model>(
  m: M | Constructor<M>,
  allowWildCard = false
): string[] {
  const constr = typeof m === "function" ? m : (m.constructor as any);
  const meta: HookMetadata = Metadata.get(constr, HookKey);
  if (!meta) return [];
  return allowWildCard
    ? [...meta.topics, constr.name.toLowerCase() + ".*"]
    : meta.topics;
};
