import { ServerRawMessage } from "./types";
import { EventSourceController, EventSourcePlus } from "event-source-plus";
import { InternalError } from "@decaf-ts/db-decorators";
import {
  parseServerEvent,
  ServerEventConnectorOptions,
  ServerStreamConnector,
} from "./ServerStreamConnector";

export type { ServerEventConnectorOptions } from "./ServerStreamConnector";

export type ServerEventConnectorHeaders =
  | Record<string, string>
  | (() => Record<string, string> | Promise<Record<string, string>>);

/**
 * @description Shared Server-Sent Events connection for a URL
 * @summary Opens (at most) one SSE stream per URL, fans its events out to the
 * registered listeners and owns reconnection: event-source-plus' own retrying is
 * disabled (it resets its back-off on every `200` and re-opens a stream that was
 * closed while waiting to retry), so failures back off here and nothing reconnects
 * once the connector is closed. A stream answered with an HTTP error, or accepted
 * and then rejected with an SSE `error` event (how NestJS reports an exception
 * raised by an `@Sse()` handler), is reported to the listeners' `onError`.
 * @class ServerEventConnector
 * @memberOf module:for-http
 */
export class ServerEventConnector extends ServerStreamConnector {
  private static readonly cache = new Map<string, ServerEventConnector>();

  /** policy used when {@link ServerEventConnector.open} is given none */
  static override defaults: Required<ServerEventConnectorOptions> = {
    reconnectDelayMs: 1000,
    maxReconnectDelayMs: 30000,
  };

  static get(url: string): ServerEventConnector {
    if (this.cache.has(url)) return this.cache.get(url) as ServerEventConnector;

    throw new InternalError(
      `Server event connector not found for URL '${url}'. Did you forget to call open()?`
    );
  }

  static open(
    url: string,
    headers?: ServerEventConnectorHeaders,
    options?: ServerEventConnectorOptions
  ): ServerEventConnector {
    if (this.cache.has(url)) return this.cache.get(url) as ServerEventConnector;

    const connector = new ServerEventConnector(url, headers, options);
    this.cache.set(url, connector);
    return connector;
  }

  static close(url: string): void {
    if (this.cache.has(url)) {
      const connector = this.cache.get(url) as ServerEventConnector;
      connector.close();
    }
  }

  protected readonly carrier = "EventSource";
  private es?: EventSourcePlus;
  private controller?: EventSourceController;

  constructor(
    url: string,
    private readonly headers?: ServerEventConnectorHeaders,
    options?: ServerEventConnectorOptions
  ) {
    super(url, options);
  }

  protected override hasTransport(): boolean {
    return this.controller !== undefined || this.es !== undefined;
  }

  protected override forget(): void {
    if (ServerEventConnector.cache.get(this.url) === this)
      ServerEventConnector.cache.delete(this.url);
  }

  protected async getHeaders(): Promise<Record<string, string>> {
    let headers = this.headers;

    if (typeof this.headers == "function") {
      headers = await Promise.resolve(this.headers());
    }

    return (headers as Record<string, string>) || {};
  }

  protected override closeTransport(): void {
    const controller = this.controller;
    this.controller = undefined;
    this.es = undefined;
    if (!controller) return;
    controller.abort();
  }

  protected override reconnectTransport(): void {
    if (this.closed || !this.controller) return;
    this.controller.reconnect();
  }

  protected override startTransport(): void {
    const log = this.log.for(this.startTransport);
    log.info(`Opening EventSource connection to ${this.url}`);
    this.attemptFailed = false;
    this.es = new EventSourcePlus(this.url, {
      // evaluated on every (re)connection, so refreshed tokens are picked up
      headers: () => this.getHeaders(),
      credentials: "include",
      // reconnection is handled by scheduleReconnect()
      retryStrategy: "on-error",
      maxRetryCount: 1,
    });

    const controller = this.es.listen({
      onResponse: ({ response }) => {
        if (this.controller !== controller) return;
        if (!response.ok) return; // reported by onResponseError
        const contentType = response.headers.get("content-type") ?? "";
        if (!contentType.includes("text/event-stream")) return;
        log.info(`Connected to ${this.url}. Ready to receive events`);
        this.markReady();
      },
      onRequestError: ({ error }) => {
        if (this.controller !== controller) return;
        log.error("Failed to establish EventSource connection", {
          url: this.url,
          error: String((error as any)?.message ?? error),
        });
        this.fail(
          new InternalError(
            `Failed to connect to ${this.url}: ${(error as any)?.message ?? error}`
          )
        );
      },
      onResponseError: ({ response, error }) => {
        if (this.controller !== controller) return;
        const status = response?.status;
        log.error("Listening failed with HTTP error response", {
          url: this.url,
          status,
          statusText: response?.statusText,
        });
        this.fail(
          new InternalError(
            status && status >= 400
              ? `HTTP ${status} ${response?.statusText ?? "error"}`
              : `Invalid event stream from ${this.url}: ${(error as any)?.message ?? error}`
          )
        );
      },
      onMessage: (message: ServerRawMessage) => {
        if (this.controller !== controller) return;
        if (message.event === "heartbeat") {
          log.debug(`Refresh connection. Heartbeat received.`);
          return;
        }
        if (message.event === "error") {
          log.error(`Server rejected the event stream: ${message.data}`, {
            url: this.url,
          });
          this.fail(new InternalError(message.data || "Event stream error"));
          return;
        }

        const raw =
          message && typeof message === "object" && "data" in message
            ? message.data
            : message;

        const event = parseServerEvent(raw);
        if (!event) {
          log.warn(`Failed to parse SSE message`, {
            url: this.url,
            raw,
          });
          return;
        }

        for (const handler of [...this.listeners]) {
          try {
            handler.onEvent(event);
          } catch (err) {
            log.error("Listener handler failed on event", { err });
          }
        }
      },
    });
    this.controller = controller;
    controller.onAbort((event) => {
      if (this.controller !== controller || event.type === "manual") return;
      if (event.type === "error")
        this.fail(new InternalError(`Event stream error: ${event.reason ?? ""}`));
      this.ready = false;
      this.scheduleReconnect();
    });
  }
}
