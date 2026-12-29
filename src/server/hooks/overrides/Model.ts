/**
 * @description Ambient `Model.hooks` augmentation for webhook metadata
 * @summary Declares the `Model.hooks` static added by this package's import-time
 * override. The runtime assignment lives in `./overrides`;
 * `@decaf-ts/for-http/server` loads it eagerly with no separate setup step.
 * @memberOf module:for-http
 */
import "@decaf-ts/decorator-validation";
import { Constructor } from "@decaf-ts/decoration";

declare module "@decaf-ts/decorator-validation" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  export namespace Model {
    /**
     * @description Lists the hook topics registered for a model
     * @summary Reads the model's `@hook()` topics and optionally appends the
     * wildcard topic `<lowercase-model-name>.*`.
     * @template M The model type extending `Model`.
     * @param {M | Constructor<M>} m - The model instance or constructor.
     * @param {boolean} allowWildcard - Whether to include the model wildcard topic.
     * @returns {string[]} The resolved hook topics.
     * @function hooks
     * @memberOf module:for-http
     */
    function hooks<M extends Model>(
      m: M | Constructor<M>,
      allowWildcard: boolean
    ): string[];
  }
}
