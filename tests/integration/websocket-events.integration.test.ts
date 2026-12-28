import { it } from "@decaf-ts/for-testing";
/**
 * WebSocket client (HttpAdapter / HttpDispatcher / ServerWebSocketConnector)
 * against a server reproducing for-nest's WebSocket events wire behaviour — see
 * WebSocketTestServer. Mirrors sse-events.integration.test.ts where possible.
 */
import { AxiosHttpAdapter } from "../../src/axios";
import { ServerWebSocketConnector } from "../../src/event";
import type { HttpConfig } from "../../src/types";
import {
  WebSocketTestServer,
  EVENTS_PROTOCOL,
  GRANT_PREFIX,
  delay,
  waitFor,
} from "./helpers/WebSocketTestServer";

jest.setTimeout(30000);

const RECONNECT = { delayMs: 100, maxDelayMs: 400 };

class Probe {}
class Other {}

type RecordingObserver = {
  class: unknown;
  events: string[];
  refresh: (...args: any[]) => Promise<void>;
};

function recordingObserver(cls: unknown = Probe): RecordingObserver {
  const events: string[] = [];
  return {
    class: cls,
    events,
    refresh: async (table: any, operation: any, id: any) => {
      events.push(
        `${typeof table === "string" ? table : table?.name}:${operation}:${id}`
      );
    },
  };
}

let aliasSeq = 0;

const openConnectors = (): string[] => [
  ...((ServerWebSocketConnector as any).cache as Map<string, unknown>).keys(),
];

function attemptUpgrade(
  url: string,
  protocols: string[]
): Promise<"open" | "closed"> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, protocols);
    let settled = false;
    const done = (result: "open" | "closed") => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {
        // already closed
      }
      resolve(result);
    };
    ws.onopen = () => done("open");
    ws.onerror = () => done("closed");
    ws.onclose = () => done("closed");
  });
}

describe("for-http WebSocket client against a for-nest-like events server", () => {
  let server: WebSocketTestServer;
  const adapters: AxiosHttpAdapter[] = [];
  const connectors: ServerWebSocketConnector[] = [];

  const adapterFor = (
    config: Partial<HttpConfig> & Record<string, any> = {}
  ) => {
    const adapter = new AxiosHttpAdapter(
      {
        protocol: "http",
        host: server.host,
        eventsListenerPath: "/events",
        eventsTransport: "websocket",
        eventsReconnect: RECONNECT,
        ...config,
      } as HttpConfig,
      `ws-it-${++aliasSeq}`
    );
    adapters.push(adapter);
    return adapter;
  };

  const subscribeGrant = async (
    cid?: string,
    topics: string[] = ["Probe.*"]
  ): Promise<string | undefined> => {
    const response = await fetch(`http://${server.host}/events/subscribe`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(cid ? { "x-correlation-id": cid } : {}),
      },
      body: JSON.stringify({ topics, grant: true }),
    });
    if (!response.ok)
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    const data = (await response.json()) as { grant?: string };
    return data.grant;
  };

  const connectorFor = (
    options: Partial<
      ConstructorParameters<typeof ServerWebSocketConnector>[1]
    > = {}
  ) => {
    const connector = ServerWebSocketConnector.open(server.wsUrl, {
      reconnectDelayMs: RECONNECT.delayMs,
      maxReconnectDelayMs: RECONNECT.maxDelayMs,
      session: `conn-${++aliasSeq}`,
      grant: () => subscribeGrant(),
      ...options,
    });
    connectors.push(connector);
    return connector;
  };

  beforeEach(async () => {
    server = new WebSocketTestServer();
    await server.start();
  });

  afterEach(async () => {
    await Promise.all(
      adapters.splice(0).map((a) => a.shutdown().catch(() => undefined))
    );
    connectors.splice(0).forEach((c) => c.close(true));
    jest.restoreAllMocks();
    await server.close();
    expect(openConnectors()).toEqual([]);
  });

  describe("grant exchange and wire contract", () => {
    it("broadcast mode asks for a grant-only subscribe and offers it in Sec-WebSocket-Protocol", async () => {
      server.subscriptionMode = false;
      const adapter = adapterFor({
        eventHeaderResolver: () => ({ authorization: "Bearer broadcast-token" }),
      });
      adapter.observe(recordingObserver() as any);
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);

      const [subscribe] = server.posts("/events/subscribe");
      expect(JSON.parse(subscribe.body)).toEqual({ topics: [], grant: true });
      expect(subscribe.headers.authorization).toBe("Bearer broadcast-token");
      expect(subscribe.headers["x-correlation-id"]).toBeDefined();
      expect(server.subscriptions.size).toBe(0);

      const [upgrade] = server.upgradeRequests();
      const grant = server.issuedGrants[0];
      expect(upgrade.path).toBe("/events");
      expect(upgrade.protocols).toEqual([
        EVENTS_PROTOCOL,
        `${GRANT_PREFIX}${grant}`,
      ]);
      expect(upgrade.headers.authorization).toBeUndefined();
      expect(server.selectedProtocols).toEqual([EVENTS_PROTOCOL]);
      expect(server.consumedGrants).toEqual([grant]);
    });

    it("subscription mode sends topics with grant: true and scopes the upgrade with the correlation id", async () => {
      const adapter = adapterFor({
        eventsSubscription: true,
        eventHeaderResolver: () => ({ authorization: "Bearer sub-token" }),
      });
      adapter.observe(recordingObserver() as any);
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);

      const [subscribe] = server.posts("/events/subscribe");
      const cid = subscribe.headers["x-correlation-id"] as string;
      expect(JSON.parse(subscribe.body)).toEqual({
        topics: ["Probe.*"],
        grant: true,
      });
      expect(subscribe.headers.authorization).toBe("Bearer sub-token");
      expect(server.subscriptions.get(cid)).toEqual(["Probe.*"]);

      const [upgrade] = server.upgradeRequests();
      expect(upgrade.path).toBe(`/events?cid=${cid}`);
      expect(upgrade.protocols).toEqual([
        EVENTS_PROTOCOL,
        `${GRANT_PREFIX}${server.issuedGrants[0]}`,
      ]);
      expect(server.streamCids.get([...server.streams][0])).toBe(cid);
    });

    it("consume a grant once: replaying an offered grant is refused", async () => {
      const connector = connectorFor();
      connector.addListener({ onEvent: () => undefined, onError: () => undefined });
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);
      const grant = server.issuedGrants[0];

      const replay = await attemptUpgrade(server.wsUrl, [
        EVENTS_PROTOCOL,
        `${GRANT_PREFIX}${grant}`,
      ]);
      expect(replay).toBe("closed");
      expect(server.streams.size).toBe(1);
      expect(server.consumedGrants).toEqual([grant]);
    });

    it("offers only base64url grants and fails closed on a malformed or missing grant", async () => {
      const bad = connectorFor({ grant: async () => "not-base64url!" });
      bad.addListener({ onEvent: () => undefined, onError: () => undefined });
      await expect(bad.ensureListening()).rejects.toThrow(/valid grant/);
      expect(server.upgradeRequests()).toHaveLength(0);
      bad.close(true);

      const missing = connectorFor({ grant: async () => undefined });
      missing.addListener({ onEvent: () => undefined, onError: () => undefined });
      await expect(missing.ensureListening()).rejects.toThrow(/valid grant/);
      expect(server.upgradeRequests()).toHaveLength(0);
      missing.close(true);
    });

    it("treats a server response without a grant as a failed admission", async () => {
      server.issueGrants = false;
      const adapter = adapterFor({ eventsSubscription: true });
      adapter.observe(recordingObserver() as any);
      expect(await waitFor(() => server.posts("/events/subscribe").length >= 1)).toBe(true);
      await delay(150);
      expect(server.upgradeRequests()).toHaveLength(0);
      expect(server.streams.size).toBe(0);
    });

    it("ignores non-string header values returned by the resolver", async () => {
      const adapter = adapterFor({
        eventHeaderResolver: () =>
          ({ authorization: "Bearer t", nested: { a: 1 } }) as any,
      });
      adapter.observe(recordingObserver() as any);
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);
      expect(server.posts("/events/subscribe")[0].headers.nested).toBeUndefined();
    });
  });

  describe("admission failures and reconnection", () => {
    it("refuses to upgrade when subscribe is rejected, refreshes headers and recovers", async () => {
      server.subscribeStatus = 403;
      let token = 0;
      const observedTokens: string[] = [];
      const adapter = adapterFor({
        eventsSubscription: true,
        eventHeaderResolver: () => {
          const value = `Bearer token-${++token}`;
          observedTokens.push(value);
          return { authorization: value };
        },
      });
      const observer = recordingObserver();
      adapter.observe(observer as any);
      expect(await waitFor(() => server.posts("/events/subscribe").length >= 2)).toBe(true);
      expect(server.upgradeRequests()).toHaveLength(0);
      expect(server.streams.size).toBe(0);
      expect(new Set(observedTokens).size).toBeGreaterThan(1);

      server.subscribeStatus = 201;
      expect(await waitFor(() => server.streams.size === 1, 3000)).toBe(true);
      const posts = server.posts("/events/subscribe");
      expect(posts[posts.length - 1].headers.authorization).toBe(
        observedTokens[observedTokens.length - 1]
      );
      server.emit("Probe", "create", "recovered");
      expect(await waitFor(() => observer.events.length === 1)).toBe(true);
    });

    it("reconnects after a normal close (1001) with a fresh single-use grant and resyncs", async () => {
      const adapter = adapterFor({ eventsSubscription: true });
      const observer = recordingObserver();
      adapter.observe(observer as any);
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);
      expect(server.posts("/events/subscribe")).toHaveLength(1);

      server.closeStreams(1001, "restarting");
      expect(
        await waitFor(
          () => server.upgradeRequests().length === 2 && server.streams.size === 1,
          3000
        )
      ).toBe(true);
      expect(
        await waitFor(() => server.posts("/events/subscribe").length === 3)
      ).toBe(true);

      const [first, second, third] = server.posts("/events/subscribe");
      expect(JSON.parse(first.body)).toEqual({
        topics: ["Probe.*"],
        grant: true,
      });
      expect(JSON.parse(second.body)).toEqual({
        topics: ["Probe.*"],
        grant: true,
      });
      expect(JSON.parse(third.body)).toEqual({ topics: ["Probe.*"] });
      expect(server.issuedGrants[0]).not.toBe(server.issuedGrants[1]);
      expect(server.consumedGrants).toEqual(server.issuedGrants.slice(0, 2));

      server.emit("Probe", "update", "after-reconnect");
      expect(await waitFor(() => observer.events.length === 1)).toBe(true);
    });

    it("reports 1008 (policy) as an error and reconnects with a new grant, not the old one", async () => {
      const errors: unknown[] = [];
      const lost: unknown[] = [];
      const connector = connectorFor({ onLost: (e) => lost.push(e) });
      connector.addListener({
        onEvent: () => undefined,
        onError: (e) => errors.push(e),
      });
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);
      const firstGrant = server.issuedGrants[0];

      server.closeStreams(1008, "grant rejected");
      expect(await waitFor(() => errors.length === 1)).toBe(true);
      expect(String(errors[0])).toContain("1008");
      expect(lost).toHaveLength(1);
      expect(String(lost[0])).toContain("1008");
      expect(
        await waitFor(() => server.streams.size === 1 && server.issuedGrants.length === 2, 3000)
      ).toBe(true);
      expect(server.issuedGrants[1]).not.toBe(firstGrant);
      expect(server.consumedGrants).toEqual([firstGrant, server.issuedGrants[1]]);
    });

    it("reports 1011 (server error) and reconnects", async () => {
      const errors: unknown[] = [];
      const connector = connectorFor();
      connector.addListener({
        onEvent: () => undefined,
        onError: (e) => errors.push(e),
      });
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);

      server.closeStreams(1011, "boom");
      expect(await waitFor(() => errors.length === 1)).toBe(true);
      expect(String(errors[0])).toContain("1011");
      expect(
        await waitFor(() => server.streams.size === 1 && server.upgradeRequests().length === 2, 3000)
      ).toBe(true);
    });

    it("a clean close (1000/1001) does not report an error but notifies loss", async () => {
      const errors: unknown[] = [];
      const lost: unknown[] = [];
      const connector = connectorFor({ onLost: (e) => lost.push(e) });
      connector.addListener({
        onEvent: () => undefined,
        onError: (e) => errors.push(e),
      });
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);

      server.closeStreams(1001, "going away");
      expect(await waitFor(() => lost.length === 1)).toBe(true);
      expect(errors).toHaveLength(0);
      expect(lost[0]).toBeUndefined();
    });

    it("notifies onEventsLost on an abnormal drop and recovers", async () => {
      const onEventsLost = jest.fn();
      const adapter = adapterFor({ eventsSubscription: true, onEventsLost });
      const observer = recordingObserver();
      adapter.observe(observer as any);
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);

      server.terminateStreams();
      expect(await waitFor(() => onEventsLost.mock.calls.length === 1)).toBe(true);
      expect(onEventsLost.mock.calls[0][0]).toBeInstanceOf(Error);
      expect(
        await waitFor(() => server.streams.size === 1 && server.upgradeRequests().length === 2, 3000)
      ).toBe(true);

      server.emit("Probe", "create", "after-drop");
      expect(await waitFor(() => observer.events.length === 1)).toBe(true);
      await adapter.shutdown();
      expect(onEventsLost).toHaveBeenCalledTimes(1);
    });

    it("stops reconnecting once closed — no orphaned stream is opened afterwards", async () => {
      server.subscribeStatus = 403;
      const connector = connectorFor();
      connector.addListener({ onEvent: () => undefined, onError: () => undefined });
      await expect(connector.ensureListening()).rejects.toThrow(/authorize/);
      expect(await waitFor(() => server.posts("/events/subscribe").length >= 1)).toBe(true);

      connector.close(true);
      const attempts = server.posts("/events/subscribe").length;
      server.subscribeStatus = 201;
      await delay(500);
      expect(server.posts("/events/subscribe").length).toBe(attempts);
      expect(server.streams.size).toBe(0);
      expect(server.upgradeRequests()).toHaveLength(0);
    });
  });

  describe("messages and delivery", () => {
    it("delivers normalized events, tolerates bad messages and keeps the connection", async () => {
      const adapter = adapterFor({ eventsSubscription: true });
      const observer = recordingObserver();
      adapter.observe(observer as any);
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);

      server.sendRaw("not-json");
      server.sendRaw(JSON.stringify({ nope: true }));
      server.heartbeat();
      expect(await waitFor(() => server.pongs >= 1)).toBe(true);
      server.emit("Probe", "create", "ok-1");
      server.emit("Probe", "update", "ok-2");
      expect(await waitFor(() => observer.events.length === 2)).toBe(true);
      expect(observer.events).toEqual([
        "Probe:create:ok-1",
        "Probe:update:ok-2",
      ]);
      expect(server.streams.size).toBe(1);
      expect(server.issuedGrants).toHaveLength(1);
    });

    it("parses omitted payload, explicit null and bulk arrays like the SSE parser", async () => {
      const events: any[] = [];
      const connector = connectorFor();
      connector.addListener({
        onEvent: (event) => events.push(event),
        onError: () => undefined,
      });
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);

      server.sendRaw(JSON.stringify(["Probe", "update", "omitted"]));
      server.sendRaw(JSON.stringify(["Probe", "update", "null", null]));
      server.sendRaw(
        JSON.stringify([
          "Probe",
          "updateAll",
          ["a", "b"],
          [JSON.stringify({ n: 1 }), JSON.stringify({ n: 2 })],
        ])
      );
      expect(await waitFor(() => events.length === 3)).toBe(true);
      expect(events[0]).toEqual(["Probe", "update", "omitted", undefined]);
      expect(events[1]).toEqual(["Probe", "update", "null", null]);
      expect(events[2]).toEqual([
        "Probe",
        "updateAll",
        ["a", "b"],
        [{ n: 1 }, { n: 2 }],
      ]);
    });

    it("delivers every event exactly once, isolating sessions even on the same URL", async () => {
      const first = adapterFor();
      const second = adapterFor();
      const separate = adapterFor({ eventsListenerPath: "/events?client=separate" });
      const observers = [first, second, separate].map((adapter) => {
        const observer = recordingObserver();
        adapter.observe(observer as any);
        return observer;
      });
      const other = recordingObserver(Other);
      first.observe(other as any);
      expect(await waitFor(() => server.streams.size === 3)).toBe(true);
      expect(server.issuedGrants).toHaveLength(3);

      server.heartbeat();
      server.emit("Probe", "create", "a");
      server.emit("Probe", "update", "a");
      server.emit("Probe", "delete", "a");
      await waitFor(() => observers.every((o) => o.events.length >= 3));
      await delay(200);
      for (const observer of observers)
        expect(observer.events).toEqual([
          "Probe:create:a",
          "Probe:update:a",
          "Probe:delete:a",
        ]);
      expect(server.pongs).toBeGreaterThanOrEqual(3);
    });

    it("ordinary topic changes sync without a grant and update server subscriptions", async () => {
      const adapter = adapterFor({ eventsSubscription: true });
      const probe = recordingObserver();
      adapter.observe(probe as any);
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);
      const cid = server.posts("/events/subscribe")[0].headers[
        "x-correlation-id"
      ] as string;

      adapter.observe(recordingObserver(Other) as any);
      expect(
        await waitFor(
          () => (server.subscriptions.get(cid) ?? []).length === 2
        )
      ).toBe(true);
      const posts = server.posts("/events/subscribe");
      expect(JSON.parse(posts[posts.length - 1].body)).toEqual({
        topics: ["Other.*", "Probe.*"],
      });
      expect(server.streams.size).toBe(1);
      expect(server.issuedGrants).toHaveLength(1);
    });
  });

  describe("takeover and lifecycle", () => {
    it("closes the old connection when a newer stream claims the same correlation id", async () => {
      const lost: unknown[] = [];
      const firstEvents: any[] = [];
      const secondEvents: any[] = [];
      const first = connectorFor({
        reconnectDelayMs: 60000,
        onLost: (e) => lost.push(e),
        grant: () => subscribeGrant("shared-cid"),
      });
      first.addListener({
        onEvent: (e) => firstEvents.push(e),
        onError: () => undefined,
      });
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);

      const second = connectorFor({
        grant: () => subscribeGrant("shared-cid"),
      });
      second.addListener({
        onEvent: (e) => secondEvents.push(e),
        onError: () => undefined,
      });
      expect(
        await waitFor(
          () => server.upgradeRequests().length === 2 && server.streams.size === 1,
          3000
        )
      ).toBe(true);
      expect(await waitFor(() => lost.length === 1)).toBe(true);
      expect(server.closeCodes).toContain(1001);

      server.emit("Probe", "update", "only-second");
      expect(await waitFor(() => secondEvents.length === 1)).toBe(true);
      await delay(100);
      expect(firstEvents).toHaveLength(0);
      first.close(true);
    });

    it("closes the socket orderly (1000) and leaves no reconnect behind", async () => {
      const connector = connectorFor();
      connector.addListener({ onEvent: () => undefined, onError: () => undefined });
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);

      connector.close(true);
      expect(await waitFor(() => server.streams.size === 0)).toBe(true);
      expect(server.closeCodes).toEqual([1000]);
      expect(openConnectors()).toEqual([]);
      await delay(400);
      expect(server.upgradeRequests()).toHaveLength(1);
    });

    it.each([false, true])(
      "shutdown closes the stream and nothing reconnects afterwards (subscription mode: %s)",
      async (eventsSubscription) => {
        server.subscriptionMode = eventsSubscription;
        const adapter = adapterFor({ eventsSubscription });
        adapter.observe(recordingObserver() as any);
        expect(await waitFor(() => server.streams.size === 1)).toBe(true);

        await adapter.shutdown();
        expect(openConnectors()).toEqual([]);
        expect(await waitFor(() => server.streams.size === 0)).toBe(true);
        expect(server.closeCodes).toEqual([1000]);
        expect(server.posts("/events/unsubscribe")).toHaveLength(1);

        const attempts = server.upgradeRequests().length;
        await delay(400);
        expect(server.upgradeRequests()).toHaveLength(attempts);
      }
    );

    it("shutdown waits for a session still authorizing, which never connects and withdraws its subscription", async () => {
      server.subscribeDelayMs = 300;
      const adapter = adapterFor({ eventsSubscription: true });
      adapter.observe(recordingObserver() as any);
      expect(
        await waitFor(() => server.posts("/events/subscribe").length === 1)
      ).toBe(true);
      const cid = server.posts("/events/subscribe")[0].headers[
        "x-correlation-id"
      ] as string;

      await adapter.shutdown();
      expect(server.subscriptions.has(cid)).toBe(false);
      expect(openConnectors()).toEqual([]);
      expect(server.upgradeRequests()).toHaveLength(0);
      await delay(400);
      expect(server.upgradeRequests()).toHaveLength(0);
      expect(server.streams.size).toBe(0);
    });

    it.each([false, true])(
      "leaves no stream behind when shut down right after observing (subscription mode: %s)",
      async (eventsSubscription) => {
        server.subscriptionMode = eventsSubscription;
        const adapter = adapterFor({ eventsSubscription });
        adapter.observe(recordingObserver() as any);
        await adapter.shutdown();
        expect(openConnectors()).toEqual([]);
        await delay(400);
        expect(server.streams.size).toBe(0);
        expect(server.upgradeRequests()).toHaveLength(0);
      }
    );

    it("stays closed after shutdown, even when observed, until initialized again", async () => {
      const adapter = adapterFor();
      const first = recordingObserver();
      adapter.observe(first as any);
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);
      await adapter.shutdown();

      const second = recordingObserver();
      adapter.observe(second as any);
      await delay(300);
      expect(server.upgradeRequests()).toHaveLength(1);
      expect(server.streams.size).toBe(0);

      await adapter.initialize();
      expect(await waitFor(() => server.streams.size === 1)).toBe(true);
      expect(await waitFor(() => server.upgradeRequests().length === 2)).toBe(true);
      server.emit("Probe", "create", "after-reinit");
      expect(
        await waitFor(() => first.events.length === 1 && second.events.length === 1)
      ).toBe(true);
    });

    it.each([false, true])(
      "page navigation keeps receiving events on the new session (subscription mode: %s)",
      async (eventsSubscription) => {
        server.subscriptionMode = eventsSubscription;
        server.enforceSubscriptions = eventsSubscription;
        server.unsubscribeDelayMs = 150;

        const adapter = adapterFor({ eventsSubscription });
        const first = recordingObserver();
        const stop = adapter.observe(first as any);
        expect(await waitFor(() => server.streams.size === 1)).toBe(true);

        stop();
        const second = recordingObserver();
        adapter.observe(second as any);
        expect(
          await waitFor(
            () =>
              server.upgradeRequests().length === 2 && server.streams.size === 1,
            3000
          )
        ).toBe(true);
        await delay(300);

        server.emit("Probe", "create", "after-navigation");
        expect(await waitFor(() => second.events.length === 1)).toBe(true);
        expect(second.events).toEqual(["Probe:create:after-navigation"]);
        expect(first.events).toEqual([]);

        const cids = server
          .posts("/events/subscribe")
          .map((r) => r.headers["x-correlation-id"]);
        expect(new Set(cids).size).toBe(2);
        const unsubscribed = server
          .posts("/events/unsubscribe")
          .map((r) => r.headers["x-correlation-id"]);
        expect(unsubscribed).toEqual([cids[0]]);
      }
    );
  });

  describe("connector API and cache isolation", () => {
    it("caches by URL and listening session and clears the cache on close", async () => {
      const first = connectorFor({ session: "same-session" });
      const again = ServerWebSocketConnector.open(server.wsUrl, {
        session: "same-session",
        grant: () => subscribeGrant(),
      });
      const other = connectorFor({ session: "other-session" });
      connectors.push(again, other);
      expect(again).toBe(first);
      expect(other).not.toBe(first);
      expect(ServerWebSocketConnector.get(server.wsUrl, "same-session")).toBe(
        first
      );

      first.close(true);
      expect(openConnectors()).toHaveLength(1);
      expect(() => ServerWebSocketConnector.get(server.wsUrl, "same-session")).toThrow(
        /not found/
      );
    });

    it("sends the subscribe POST with credentials so cookie-based auth reaches it", async () => {
      const fetchSpy = jest.spyOn(globalThis, "fetch");
      const adapter = adapterFor({ eventsSubscription: true });
      adapter.observe(recordingObserver() as any);
      expect(
        await waitFor(() => server.posts("/events/subscribe").length === 1)
      ).toBe(true);

      const subscribeCall = fetchSpy.mock.calls.find(([url]) =>
        String(url).endsWith("/events/subscribe")
      );
      expect(subscribeCall?.[1]).toEqual(
        expect.objectContaining({ credentials: "include" })
      );
    });

    it("reports grant errors to listeners and never opens an upgrade when the grant POST is refused", async () => {
      server.subscribeStatus = 403;
      const errors: unknown[] = [];
      const connector = connectorFor();
      connector.addListener({
        onEvent: () => undefined,
        onError: (e) => errors.push(e),
      });
      await expect(connector.ensureListening()).rejects.toThrow(/403/);
      expect(errors).toHaveLength(1);
      expect(String(errors[0])).toContain("403");
      expect(server.upgradeRequests()).toHaveLength(0);
    });
  });
});
