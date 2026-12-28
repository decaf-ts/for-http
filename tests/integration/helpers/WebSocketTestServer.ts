import http, { IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { AddressInfo } from "node:net";
import { WebSocketServer, WebSocket } from "ws";

export const EVENTS_PROTOCOL = "decaf-events.v1";
export const GRANT_PREFIX = "decaf-grant.";

export type RecordedRequest = {
  method: string;
  path: string;
  headers: IncomingMessage["headers"];
  body: string;
  at: number;
  protocols?: string[];
};

type PendingGrant = {
  grant: string;
  cid?: string;
  topics: string[];
};

/**
 * Minimal WebSocket events server reproducing the wire behaviour of for-nest's
 * WebSocket carrier: the authenticated `POST subscribe` issues a short-lived
 * single-use grant, the browser upgrade offers `decaf-events.v1` and
 * `decaf-grant.<grant>` in `Sec-WebSocket-Protocol`, the server selects only the
 * fixed protocol, consumes the grant once and binds the socket to the grant's
 * correlation id. Messages are the JSON of the SSE tuple.
 */
export class WebSocketTestServer {
  readonly requests: RecordedRequest[] = [];
  readonly upgrades: RecordedRequest[] = [];
  readonly streams = new Set<WebSocket>();
  readonly streamCids = new Map<WebSocket, string | undefined>();
  readonly subscriptions = new Map<string, string[]>();
  readonly closeCodes: number[] = [];
  readonly issuedGrants: string[] = [];
  readonly consumedGrants: string[] = [];
  readonly selectedProtocols: string[] = [];
  /** deliver events only to sockets whose correlation id subscribed the model */
  enforceSubscriptions = false;
  /** emulate subscription mode on the server (false for grant-only broadcast) */
  subscriptionMode = true;
  /** whether the subscribe endpoint issues a grant when asked */
  issueGrants = true;
  /** HTTP status of the subscribe endpoint (>= 400 simulates refused admission) */
  subscribeStatus = 201;
  /** whether a newer stream of the same correlation id evicts the previous one */
  takeover = true;
  subscribeDelayMs = 0;
  unsubscribeDelayMs = 0;
  pongs = 0;
  private readonly pendingGrants = new Map<string, PendingGrant>();
  private readonly grantByCid = new Map<string, string>();
  private server?: http.Server;
  private wss?: WebSocketServer;
  private seq = 0;
  private grantSeq = 0;

  get host(): string {
    return `127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
  }

  get wsUrl(): string {
    return `ws://${this.host}/events`;
  }

  posts(path: string): RecordedRequest[] {
    return this.requests.filter((r) => r.method === "POST" && r.path === path);
  }

  upgradeRequests(): RecordedRequest[] {
    return this.upgrades.filter((r) => r.method === "GET");
  }

  async start(): Promise<void> {
    this.wss = new WebSocketServer({
      noServer: true,
      clientTracking: false,
      handleProtocols: (protocols: Set<string>) =>
        protocols.has(EVENTS_PROTOCOL) ? EVENTS_PROTOCOL : false,
    });
    this.server = http.createServer((req, res) => this.handle(req, res));
    this.server.on("upgrade", (req, socket, head) =>
      this.upgrade(req, socket as unknown as Duplex, head)
    );
    await new Promise<void>((resolve) =>
      this.server!.listen(0, "127.0.0.1", resolve)
    );
  }

  private handle(req: IncomingMessage, res: ServerResponse) {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const path = (req.url ?? "").split("?")[0];
      this.requests.push({
        method: req.method ?? "",
        path: req.url ?? "",
        headers: req.headers,
        body,
        at: Date.now(),
      });
      const cid = req.headers["x-correlation-id"] as string | undefined;

      if (req.method === "POST" && path === "/events/subscribe") {
        if (this.subscribeStatus >= 400) {
          res.writeHead(this.subscribeStatus, {
            "content-type": "application/json",
          });
          return res.end(JSON.stringify({ status: this.subscribeStatus }));
        }
        const payload = JSON.parse(body || "{}") as {
          topics?: unknown;
          grant?: unknown;
        };
        const topics = Array.isArray(payload.topics)
          ? payload.topics.filter((t): t is string => typeof t === "string")
          : [];
        let grant: string | undefined;
        if (payload.grant === true && this.issueGrants) {
          if (cid) this.revokeGrants(cid);
          grant = Buffer.from(`grant-${++this.grantSeq}`).toString("base64url");
          this.issuedGrants.push(grant);
          this.pendingGrants.set(grant, { grant, cid, topics });
          if (cid) this.grantByCid.set(cid, grant);
        }
        if (this.subscriptionMode && cid) this.subscriptions.set(cid, topics);
        setTimeout(() => {
          res.writeHead(201, { "content-type": "application/json" });
          res.end(
            JSON.stringify(
              this.subscriptionMode
                ? { fingerprint: cid, topics, ...(grant ? { grant } : {}) }
                : { enabled: false, ...(grant ? { grant } : {}) }
            )
          );
        }, this.subscribeDelayMs);
        return;
      }

      if (req.method === "POST" && path === "/events/unsubscribe") {
        setTimeout(() => {
          if (cid) {
            this.revokeGrants(cid);
            this.subscriptions.delete(cid);
          }
          res.writeHead(201, { "content-type": "application/json" });
          res.end(
            JSON.stringify(
              this.subscriptionMode
                ? { unsubscribed: true, fingerprint: cid }
                : { enabled: false }
            )
          );
        }, this.unsubscribeDelayMs);
        return;
      }

      res.writeHead(404, { "content-type": "application/json" });
      res.end(
        JSON.stringify({ status: 404, error: `Cannot ${req.method} ${path}` })
      );
    });
  }

  private revokeGrants(cid: string): void {
    const pending = this.grantByCid.get(cid);
    if (!pending) return;
    this.grantByCid.delete(cid);
    this.pendingGrants.delete(pending);
  }

  private refuse(socket: Duplex, status: string): void {
    socket.once("finish", () => socket.destroy());
    socket.end(
      `HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`
    );
  }

  private upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    socket.on("error", () => socket.destroy());
    const offered = String(req.headers["sec-websocket-protocol"] ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    this.upgrades.push({
      method: req.method ?? "",
      path: req.url ?? "",
      headers: req.headers,
      body: "",
      at: Date.now(),
      protocols: offered,
    });
    const path = (req.url ?? "").split("?")[0];
    if (path !== "/events") return this.refuse(socket, "404 Not Found");
    if (!offered.includes(EVENTS_PROTOCOL))
      return this.refuse(socket, "400 Bad Request");
    const offeredGrant = offered.find((value) =>
      value.startsWith(GRANT_PREFIX)
    );
    if (!offeredGrant) return this.refuse(socket, "401 Unauthorized");
    const grant = offeredGrant.slice(GRANT_PREFIX.length);
    if (!/^[A-Za-z0-9_-]+$/.test(grant))
      return this.refuse(socket, "400 Bad Request");
    const pending = this.pendingGrants.get(grant);
    if (!pending) return this.refuse(socket, "403 Forbidden");
    this.pendingGrants.delete(grant);
    if (pending.cid && this.grantByCid.get(pending.cid) === grant)
      this.grantByCid.delete(pending.cid);
    this.consumedGrants.push(grant);
    this.wss!.handleUpgrade(req, socket, head, (ws) =>
      this.accept(ws, pending.cid)
    );
  }

  private accept(socket: WebSocket, cid?: string): void {
    if (socket.protocol) this.selectedProtocols.push(socket.protocol);
    if (this.takeover && cid) {
      for (const [existing, existingCid] of [...this.streamCids]) {
        if (existingCid === cid && existing.readyState === WebSocket.OPEN)
          existing.close(1001, "superseded");
      }
    }
    this.streams.add(socket);
    this.streamCids.set(socket, cid);
    socket.on("pong", () => {
      this.pongs++;
    });
    socket.on("error", () => socket.terminate());
    socket.on("close", (code) => {
      this.closeCodes.push(code);
      this.streams.delete(socket);
      this.streamCids.delete(socket);
    });
  }

  private subscribed(socket: WebSocket, model: string): boolean {
    if (!this.enforceSubscriptions) return true;
    const cid = this.streamCids.get(socket);
    const topics = (cid && this.subscriptions.get(cid)) || [];
    return topics.some(
      (t) => t === "*" || t === model || t.startsWith(`${model}.`)
    );
  }

  /** broadcasts a for-nest shaped event: [model, operation, id, payload] */
  emit(model: string, operation: string, id: string, payload: object = {}) {
    const data = JSON.stringify([model, operation, id, JSON.stringify(payload)]);
    for (const socket of this.streams)
      if (this.subscribed(socket, model))
        if (socket.readyState === WebSocket.OPEN) socket.send(data);
  }

  /** sends one raw text frame to every subscribed stream */
  sendRaw(text: string, model?: string) {
    for (const socket of this.streams)
      if (socket.readyState === WebSocket.OPEN && (!model || this.subscribed(socket, model)))
        socket.send(text);
  }

  /** native server ping; the browser (or Node) answers with a pong */
  heartbeat() {
    for (const socket of this.streams)
      if (socket.readyState === WebSocket.OPEN) socket.ping();
  }

  /** ends every open stream with a given close code */
  closeStreams(code = 1001, reason = "server closing") {
    for (const socket of [...this.streams])
      if (socket.readyState === WebSocket.OPEN) socket.close(code, reason);
  }

  /** drops every open stream without a close handshake (abnormal closure) */
  terminateStreams() {
    for (const socket of [...this.streams]) socket.terminate();
  }

  async close(): Promise<void> {
    for (const socket of [...this.streams]) socket.terminate();
    this.wss?.close();
    this.server?.closeAllConnections?.();
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }
}

export const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function waitFor(
  predicate: () => boolean,
  timeoutMs = 5000,
  stepMs = 20
): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return true;
    await delay(stepMs);
  }
  return predicate();
}
