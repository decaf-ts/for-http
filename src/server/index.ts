/**
 * @description HTTP server module barrel for `@decaf-ts/for-http/server`
 * @summary Re-exports the server overrides, controllers, transformers, logging,
 * auth, and gates primitives. Importing this entry executes the static
 * import-time contract: `./overrides` assigns the single-owner
 * `Adapter.transformerFor`, `Adapter.flavoursToTransform`, and
 * `Context.prototype.toResponse` helpers, while `./logging/params` registers the
 * `ip`, `sessionId`, and `sessionType` log parameter renderers. No separate
 * server setup step is required.
 * @memberOf module:for-http
 */
export * from "./overrides";
export * from "./controllers";
export * from "./transformers";
export * from "./constants";
export * from "./decorators";
export * from "./types";
export * from "./logging";
export * from "./auth";
export * from "./gates";

import "./logging/params";
export * from "../errors";
