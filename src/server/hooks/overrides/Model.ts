import type { Constructor } from "@decaf-ts/decoration";
import type { Model as ModelClass } from "@decaf-ts/decorator-validation";

declare module "@decaf-ts/decorator-validation" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  export namespace Model {
    function hooks<M extends ModelClass>(
      m: M | Constructor<M>,
      allowWildcard: boolean
    ): string[];
  }
}
