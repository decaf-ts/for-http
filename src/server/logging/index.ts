/**
 * @description HTTP server logging barrel
 * @summary Intentionally exports no runtime values. The HTTP log parameter
 * renderers (`ip`, `sessionId`, and `sessionType`) are registered in the
 * shared logging parameter registry as an import-time side effect by
 * `./logging/params`, which `@decaf-ts/for-http/server` imports eagerly.
 * There are no registration helper functions to export.
 * @memberOf module:for-http
 */
export {};
