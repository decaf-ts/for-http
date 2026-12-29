import { HookKey } from "./constants";
import { apply, Metadata, metadata } from "@decaf-ts/decoration";
import { OperationKeys } from "@decaf-ts/db-decorators";
import { keyToTopic } from "./utils";

/**
 * @description Metadata describing a webhook hook subscription.
 * @summary Metadata describing a webhook hook subscription.
 */
export type HookMetadata = {
  topics: string[];
};

/**
 * @description Declares a webhook hook handler for a route or service.
 * @summary Declares a webhook hook handler for a route or service.
 * @param {any} ops - The ops input.
 * @returns {any} The resulting value.
 */
export function hook(
  ops: OperationKeys[] = [
    OperationKeys.CREATE,
    OperationKeys.UPDATE,
    OperationKeys.DELETE,
  ]
) {
  return function hook(target: any) {
    const meta: HookMetadata = {
      topics: ops.map((o) => `${target.name.toLowerCase()}.${keyToTopic(o)}`),
    };
    Metadata.set(HookKey, target.name, Metadata.constr(target));
    return apply(metadata(HookKey, meta))(target);
  };
}
