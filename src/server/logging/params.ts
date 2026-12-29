/**
 * @description Import-time HTTP server log parameter registrations
 * @summary Registers the `ip`, `sessionId`, and `sessionType` parameter
 * definitions in the shared `logParameterRegistry` when this module is
 * imported. `@decaf-ts/for-http/server` imports this module eagerly, so
 * importing the server entry applies these renderers without a separate
 * registration call.
 * @memberOf module:for-http
 */
import { logParameterRegistry } from "@decaf-ts/logging";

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
