import { logParameterRegistry } from "@decaf-ts/logging";

let registered = false;

/**
 * @description Registers the HTTP server log parameter renderers
 * @summary Adds the `ip`, `sessionId`, and `sessionType` parameter definitions used by the for-http server logging surface. Safe to call repeatedly.
 * @returns {void}
 * @function registerHttpLogParams
 * @memberOf module:for-http/server
 */
export function registerHttpLogParams(): void {
  if (registered) return;
  logParameterRegistry.register({
    key: "ip",
    shouldInclude(payload) {
      return Boolean((payload.config as Record<string, unknown>).ip);
    },
    render(payload) {
      return String((payload.config as Record<string, unknown>).ip);
    },
    style(rendered, payload) {
      return payload.applyTheme(rendered, "id");
    },
  });

  logParameterRegistry.register({
    key: "sessionId",
    shouldInclude(payload) {
      return Boolean((payload.config as Record<string, unknown>).sessionId);
    },
    render(payload) {
      return String((payload.config as Record<string, unknown>).sessionId);
    },
    style(rendered, payload) {
      return payload.applyTheme(rendered, "id");
    },
  });

  logParameterRegistry.register({
    key: "sessionType",
    shouldInclude(payload) {
      return Boolean((payload.config as Record<string, unknown>).sessionType);
    },
    render(payload) {
      return String((payload.config as Record<string, unknown>).sessionType);
    },
    style(rendered, payload) {
      return payload.applyTheme(rendered, "app");
    },
  });
  registered = true;
}
