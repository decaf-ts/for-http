import { EventHandlers, ServerEvent } from "./types";
import { Serialization } from "@decaf-ts/decorator-validation";
import { Context, ContextualLoggedClass } from "@decaf-ts/core";
import { InternalError } from "@decaf-ts/db-decorators";

/**
 * @description Reconnection policy of a stream connector
 * @summary Failed attempts (network errors, HTTP errors, streams rejected by the
 * server) back off exponentially from `reconnectDelayMs` up to
 * `maxReconnectDelayMs`; a healthy stream that ends cleanly reconnects after
 * `reconnectDelayMs`.
 * @typedef {Object} ServerEventConnectorOptions
 * @property {number} [reconnectDelayMs=1000] - Delay before the first reconnection
 * @property {number} [maxReconnectDelayMs=30000] - Upper bound for the delay
 * @memberOf module:for-http
 */
export type ServerEventConnectorOptions = {
  reconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
};

type OpenWaiter = {
  resolve: () => void;
  reject: (reason?: unknown) => void;
};

/**
 * @description Parses a received event frame into a normalized {@link ServerEvent}
 * @summary Accepts the JSON of the event tuple `[model, operation, id, payload]`
 * (or an already parsed tuple) and deserializes the payload, including bulk
 * payload arrays. Returns null when the frame is not a valid event tuple.
 * @param {unknown} raw - The raw frame (string or parsed value)
 * @return {ServerEvent<any> | null} The parsed event, or null when invalid
 */
export function parseServerEvent(raw: unknown): ServerEvent<any> | null {
  const deserializePayload = (value: unknown): any => {
    if (typeof value !== "string") return value;
    try {
      return Serialization.deserialize(value);
    } catch {
      try {
        return JSON.parse(value);
      } catch {
        return value;
      }
    }
  };
  try {
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(data) || data.length < 3) return null;

    const [eventName, operationKey, objectId, rawPayload] = data;
    if (typeof eventName !== "string") return null;

    let payload: Record<string, any> | Array<Record<string, any>>;
    if (Array.isArray(rawPayload)) {
      payload = rawPayload.map((item) => deserializePayload(item));
    } else {
      payload = deserializePayload(rawPayload);
    }
    return [eventName, String(operationKey), objectId, payload] as const;
  } catch {
    return null;
  }
}

/**
 * @description Shared session logic for the event stream carriers
 * @summary Owns the listener fan-out, the readiness waiters, the reconnection
 * back-off and the close semantics shared by {@link ServerEventConnector} and
 * {@link ServerWebSocketConnector}. Subclasses create and tear down their
 * transport and report messages with {@link markReady}, {@link fail} and
 * {@link handlePayload}.
 * @class ServerStreamConnector
 * @memberOf module:for-http
 */
export abstract class ServerStreamConnector extends ContextualLoggedClass<
  Context<any>
> {
  /** policy used when a connector is given none */
  static defaults: Required<ServerEventConnectorOptions> = {
    reconnectDelayMs: 1000,
    maxReconnectDelayMs: 30000,
  };

  protected readonly policy: Required<ServerEventConnectorOptions>;
  protected listeners: Set<EventHandlers> = new Set();
  private waiters: OpenWaiter[] = [];
  protected ready = false;
  protected closed = false;
  /** consecutive failed attempts, drives the back-off */
  protected failures = 0;
  /** whether the current attempt failed (HTTP error, stream error, network) */
  protected attemptFailed = false;
  protected reconnectTimer?: ReturnType<typeof setTimeout>;
  /** whether a connection attempt was started (it may be reconnecting) */
  protected started = false;

  /** short carrier name used in log messages */
  protected abstract readonly carrier: string;

  protected constructor(
    protected readonly url: string,
    options?: ServerEventConnectorOptions
  ) {
    super();
    const defaults = (
      this.constructor as typeof ServerStreamConnector
    ).defaults;
    this.policy = {
      reconnectDelayMs: options?.reconnectDelayMs ?? defaults.reconnectDelayMs,
      maxReconnectDelayMs:
        options?.maxReconnectDelayMs ?? defaults.maxReconnectDelayMs,
    };
  }

  /** starts the transport of a first connection attempt */
  protected abstract startTransport(): void;

  /** reconnects the transport after the back-off delay */
  protected abstract reconnectTransport(): void;

  /** releases the underlying transport */
  protected abstract closeTransport(): void;

  /** removes this connector from the carrier cache */
  protected abstract forget(): void;

  /** whether a transport was created (used only for close logging) */
  protected abstract hasTransport(): boolean;

  /** whether a stream was created (it may be reconnecting) */
  isOpen(): boolean {
    return this.started;
  }

  /** whether the stream is currently established */
  isConnected(): boolean {
    return this.ready;
  }

  close(force: boolean = false): void {
    const log = this.log.for(this.close);

    if (this.listeners.size > 0 && !force) {
      log.warn(
        `Skipping ${this.carrier} connection close ${this.url} — ${this.listeners.size} active listener(s) remaining.`
      );
      return;
    }

    this.closed = true;
    this.started = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    this.ready = false;
    this.listeners.clear();
    this.settleWaiters(new InternalError(`Connection to ${this.url} closed`));
    this.forget();

    if (!this.hasTransport()) {
      log.debug(`Closed ${this.carrier} connector for ${this.url} (never opened)`);
      this.closeTransport();
      return;
    }
    log.info(`Closing ${this.carrier} connection for listening URL ${this.url}`);
    try {
      this.closeTransport();
    } finally {
      log.info(
        `${this.carrier} connection ${this.url} closed and removed from pool`
      );
    }
  }

  protected settleWaiters(error?: unknown): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const waiter of waiters) {
      if (error) waiter.reject(error);
      else waiter.resolve();
    }
  }

  private notifyError(error: unknown): void {
    for (const handler of [...this.listeners]) {
      try {
        handler.onError(error);
      } catch (err: unknown) {
        this.log
          .for(this.notifyError)
          .error(`Listener error handler failed: ${err}`);
      }
    }
  }

  /** marks the current attempt as failed, fails pending waiters, tells listeners */
  protected fail(error: unknown): void {
    this.ready = false;
    if (this.attemptFailed) return;
    this.attemptFailed = true;
    this.settleWaiters(error);
    this.notifyError(error);
  }

  /** marks the stream as established and notifies listeners */
  protected markReady(): void {
    this.ready = true;
    this.settleWaiters();
    for (const handler of [...this.listeners]) {
      try {
        handler.onOpen?.();
      } catch (err: unknown) {
        this.log.for(this.markReady).error(`Listener open handler failed: ${err}`);
      }
    }
  }

  /** parses a received frame and fans the event out to the listeners */
  protected handlePayload(raw: unknown): void {
    const log = this.log.for(this.handlePayload);
    const event = parseServerEvent(raw);
    if (!event) {
      log.warn(`Failed to parse ${this.carrier} message`, {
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
  }

  protected scheduleReconnect(): void {
    if (this.closed || !this.started || this.reconnectTimer) return;
    const log = this.log.for(this.scheduleReconnect);
    if (this.attemptFailed) this.failures++;
    else this.failures = 0;
    const base = Math.min(
      this.policy.maxReconnectDelayMs,
      this.policy.reconnectDelayMs * 2 ** Math.max(0, this.failures - 1)
    );
    // up to 20% jitter so clients don't reconnect in lockstep after a restart
    const delay = Math.round(base * (1 + Math.random() * 0.2));
    log.info(
      `${this.carrier} ${this.url} ${this.attemptFailed ? "failed" : "ended"}; reconnecting in ${delay}ms`
    );
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      if (this.closed || !this.started) return;
      this.attemptFailed = false;
      this.reconnectTransport();
    }, delay);
  }

  /**
   * @description Waits for the shared stream to be established
   * @summary Opens the stream when needed and resolves once the server accepted
   * it. Rejects when that attempt fails; the connector keeps reconnecting in the
   * background until it is closed.
   * @return {Promise<void>}
   */
  async ensureListening(): Promise<void> {
    if (this.closed)
      throw new InternalError(`Connection to ${this.url} is closed`);
    if (this.ready) return;
    const opened = new Promise<void>((resolve, reject) =>
      this.waiters.push({ resolve, reject })
    );
    if (!this.started) {
      this.started = true;
      this.startTransport();
    }
    return opened;
  }

  addListener(handlers: EventHandlers): () => void {
    const log = this.log.for(this.addListener);
    log.info(
      `Registering listener for connection ${this.url} — ${this.listeners.size} active listener(s)`
    );

    this.listeners.add(handlers);
    this.ensureListening().then(
      () =>
        log.info(
          `Listener registered for connection ${this.url} — total listener(s): ${this.listeners.size}`
        ),
      (error: unknown) =>
        log.warn(
          `Connection ${this.url} not established yet (${error}); retrying in the background`
        )
    );
    return () => this.removeListener(handlers);
  }

  removeListener(handlers: EventHandlers): void {
    const log = this.log.for(this.removeListener);
    const existed = this.listeners.has(handlers);

    log.info(
      `Unregistering listener for connection ${this.url}. Current active listeners: ${this.listeners.size}`,
      {
        listenerFound: existed,
      }
    );

    if (existed) {
      this.listeners.delete(handlers);
      log.debug(
        `Listener unregistered for connection ${this.url} — total listener(s): ${this.listeners.size}`
      );
    }

    if (this.listeners.size === 0) {
      log.info(
        `No listeners remaining. Closing ${this.carrier} connection ${this.url}.`,
        {
          url: this.url,
          listeners: this.listeners.size,
        }
      );
      this.close();
    }
  }
}
