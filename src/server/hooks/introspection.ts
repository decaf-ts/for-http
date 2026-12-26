import { Constructor, Metadata } from "@decaf-ts/decoration";
import { Model } from "@decaf-ts/decorator-validation";
import { HookKey } from "./constants";
import type { HookMetadata } from "./decorators";

/**
 * @description Lists the hook topics declared for a model
 * @summary Reads the `@hook()` metadata for the model constructor and returns its topics, optionally appending the model-scoped wildcard topic.
 * @template M The model type.
 * @param {M | Constructor<M>} m - The model instance or constructor to inspect.
 * @param {boolean} [allowWildCard=false] - When `true`, appends the `<model>.*` wildcard topic.
 * @returns {string[]} The declared hook topics.
 * @function modelHooks
 * @memberOf module:for-http/server
 */
export function modelHooks<M extends Model>(
  m: M | Constructor<M>,
  allowWildCard = false
): string[] {
  const constr = typeof m === "function" ? m : (m.constructor as any);
  const meta: HookMetadata = Metadata.get(constr, HookKey);
  if (!meta) return [];
  return allowWildCard
    ? [...meta.topics, constr.name.toLowerCase() + ".*"]
    : meta.topics;
}
