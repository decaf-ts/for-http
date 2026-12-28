import { InternalError } from "@decaf-ts/db-decorators";
import {
  ServerEventConnectorOptions,
  ServerStreamConnector,
} from "./ServerStreamConnector";

/** fixed subprotocol every WebSocket stream offers and the server selects */
const DECAF_EVENTS_PROTOCOL = "decaf-events.v1";
/** subprotocol prefix carrying the single-use admission grant */
const DECAF_GRANT_PROTOCOL_PREFIX = "decaf-grant.";
/** base64url characters only, so the grant cannot inject protocol tokens */
const GRANT_PATTERN = /^[A-Za-z0-9_-]+$/;

/**
 * @description Options of a {@link ServerWebSocketConnector}
 * @summary Extends the reconnection policy with the per-attempt authorization
 * (each connection attempt needs a fresh single-use grant), the unexpected-loss
 * callback and the listening session used to isolate the connector cache.
 * @typedef {Object} ServerWebSocketConnectorOptions
 * @property {function(): Promise<string|undefined>} grant - Resolves a fresh single-use admission grant for each connection attempt
 * @property {function(unknown=): void} [onLost] - Called when an established connection closes without {@link ServerWebSocketConnector.close} being called
 * @property {string} [session] - Listening session that isolates the connector cache; sessions sharing a URL do not share a connection
 * @memberOf module:for-http
 */
export type ServerWebSocketConnectorOptions = ServerEventConnectorOptions & {
  grant: () => Promise<string | undefined>;
  onLost?: (error?: unknown) => void;
  session?: string;
};

/** close codes after which the server ended the stream normally */
function isNormalClose(code: number): boolean {
  return code === 1000 || code === 1001;
}

/**
 * @description Shared WebSocket connection for a URL and listening session
 * @summary Opens (at most) one WebSocket connection per URL and session, fans
 * its events out to the registered listeners and owns reconnection. A browser
 * cannot set headers on the upgrade, so every connection attempt first calls
 * the `grant` provider (the authenticated subscribe POST), offers the fixed
 * `decaf-events.v1` protocol and `decaf-grant.<grant>` in
 * `Sec-WebSocket-Protocol`, and never logs the offer. Events arrive as the same
 * JSON tuple the SSE stream sends. Close codes 1000 and 1001 reconnect after
 * the first delay; 1008 (policy, e.g. a rejected grant) fails the attempt and
 * the next attempt requests a new grant; 1011 (server error) and abnormal
 * closes fail the attempt and back off. A loss of an established connection
 * without {@link ServerWebSocketConnector.close} notifies `onLost`.
 * @class ServerWebSocketConnector
 * @memberOf module:for-http
 */
export class ServerWebSocketConnector extends ServerStreamConnector {
  private static readonly cache = new Map<string, ServerWebSocketConnector>();

  /** policy used when {@link ServerWebSocketConnector.open} is given none */
  static override defaults: Required<ServerEventConnectorOptions> = {
    reconnectDelayMs: 1000,
    maxReconnectDelayMs: 30000,
  };

  private static cacheKey(url: string, session?: string): string {
    return session ? `${url}\u0000${session}` : url;
  }

  static get(url: string, session?: string): ServerWebSocketConnector {
    const key = this.cacheKey(url, session);
    if (this.cache.has(key))
      return this.cache.get(key) as ServerWebSocketConnector;

    throw new InternalError(
      `Server WebSocket connector not found for URL '${url}'. Did you forget to call open()?`
    );
  }

  static open(
    url: string,
    options: ServerWebSocketConnectorOptions
  ): ServerWebSocketConnector {
    const key = this.cacheKey(url, options?.session);
    if (this.cache.has(key))
      return this.cache.get(key) as ServerWebSocketConnector;

    const connector = new ServerWebSocketConnector(url, options);
    this.cache.set(key, connector);
    return connector;
  }

  static close(url: string, session?: string): void {
    const key = this.cacheKey(url, session);
    if (this.cache.has(key)) {
      const connector = this.cache.get(key) as ServerWebSocketConnector;
      connector.close();
    }
  }

  protected readonly carrier = "WebSocket";
  private readonly cacheKey: string;
  private readonly grantProvider: () => Promise<string | undefined>;
  private readonly onLost?: (error?: unknown) => void;
  private socket?: WebSocket;
  /** invalidates pending authorization callbacks of superseded attempts */
  private attempt = 0;

  constructor(url: string, options: ServerWebSocketConnectorOptions) {
    super(url, options);
    if (typeof options?.grant !== "function")
      throw new InternalError(
        "A WebSocket connector requires a grant provider for each connection attempt"
      );
    this.cacheKey = ServerWebSocketConnector.cacheKey(url, options.session);
    this.grantProvider = options.grant;
    this.onLost = options.onLost;
  }

  protected override hasTransport(): boolean {
    return this.socket !== undefined;
  }

  protected override forget(): void {
    if (ServerWebSocketConnector.cache.get(this.cacheKey) === this)
      ServerWebSocketConnector.cache.delete(this.cacheKey);
  }

  protected override closeTransport(): void {
    this.attempt++;
    const socket = this.socket;
    this.socket = undefined;
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
    try {
      if (socket.readyState === WebSocket.CONNECTING) socket.close();
      else if (socket.readyState === WebSocket.OPEN) socket.close(1000);
    } catch {
      // the socket is already gone
    }
  }

  protected override startTransport(): void {
    this.connectAttempt();
  }

  protected override reconnectTransport(): void {
    this.connectAttempt();
  }

  private connectAttempt(): void {
    const log = this.log.for(this.connectAttempt);
    const token = ++this.attempt;
    this.attemptFailed = false;
    log.info(`Opening WebSocket connection to ${this.url}`);

    let authorization: Promise<string | undefined>;
    try {
      authorization = Promise.resolve(this.grantProvider());
    } catch (error) {
      authorization = Promise.reject(error);
    }

    authorization.then(
      (grant) => {
        if (this.closed || token !== this.attempt) return;
        if (typeof grant !== "string" || !GRANT_PATTERN.test(grant)) {
          this.fail(
            new InternalError(
              `WebSocket authorization for ${this.url} did not return a valid grant`
            )
          );
          this.scheduleReconnect();
          return;
        }
        this.openSocket(grant);
      },
      (error: unknown) => {
        if (this.closed || token !== this.attempt) return;
        log.error("Failed to authorize WebSocket connection", {
          url: this.url,
          error: String((error as any)?.message ?? error),
        });
        this.fail(
          new InternalError(
            `Failed to authorize WebSocket connection to ${this.url}: ${(error as any)?.message ?? error}`
          )
        );
        this.scheduleReconnect();
      }
    );
  }

  private openSocket(grant: string): void {
    const log = this.log.for(this.openSocket);
    // the offer is never logged: it carries the single-use grant
    const protocols = [
      DECAF_EVENTS_PROTOCOL,
      `${DECAF_GRANT_PROTOCOL_PREFIX}${grant}`,
    ];
    let socket: WebSocket;
    try {
      socket = new WebSocket(this.url, protocols);
    } catch (error) {
      this.fail(
        new InternalError(
          `Failed to create WebSocket for ${this.url}: ${(error as any)?.message ?? error}`
        )
      );
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    let connected = false;

    socket.onopen = () => {
      if (this.socket !== socket || this.closed) return;
      connected = true;
      this.failures = 0;
      log.info(`Connected to ${this.url}. Ready to receive events`);
      this.markReady();
    };

    socket.onmessage = (event: MessageEvent) => {
      if (this.socket !== socket || this.closed) return;
      if (typeof event.data !== "string") {
        log.warn(`Ignoring non-text WebSocket message`, { url: this.url });
        return;
      }
      this.handlePayload(event.data);
    };

    socket.onerror = () => {
      if (this.socket !== socket || this.closed) return;
      log.error("WebSocket connection error", { url: this.url });
      this.fail(
        new InternalError(`WebSocket connection to ${this.url} failed`)
      );
    };

    socket.onclose = (event: CloseEvent) => {
      if (this.socket !== socket) return;
      this.socket = undefined;
      this.ready = false;
      if (this.closed) return;

      const code = event.code;
      const reason = event.reason || "";
      const normal = isNormalClose(code);
      const detail = `${code}${reason ? ` ${reason}` : ""}`;
      const error = new InternalError(`WebSocket closed (${detail})`);

      if (normal) {
        log.info(`WebSocket connection ${this.url} closed (${detail}); reconnecting`);
      } else if (code === 1008) {
        log.error(
          `WebSocket grant rejected by ${this.url} (${detail}); a new grant will be requested`
        );
        this.fail(error);
      } else if (code === 1011) {
        log.error(`WebSocket server error on ${this.url} (${detail})`);
        this.fail(error);
      } else {
        log.error(`WebSocket connection ${this.url} closed unexpectedly (${detail})`);
        this.fail(error);
      }

      if (connected) this.notifyLost(normal ? undefined : error);
      this.scheduleReconnect();
    };
  }

  private notifyLost(error?: unknown): void {
    if (!this.onLost) return;
    try {
      this.onLost(error);
    } catch (err: unknown) {
      this.log.for(this.notifyLost).error(`Listener lost handler failed: ${err}`);
    }
  }
}
