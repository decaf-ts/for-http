![Banner](./workdocs/assets/decaf-logo.svg)

# decaf-ts/for-http

HTTP integration layer for decaf-ts: a generic `HttpAdapter` with an Axios implementation, `RestService`/`RestRepository` for REST-backed persistence, prepared-statement pagination, SSE observer event bridging, and framework-agnostic server primitives (route metadata, model controller generation, auth, request-to-context transformers, and a webhook engine).

> Release docs refreshed on 2025-11-26. See [workdocs/reports/RELEASE_NOTES.md](./workdocs/reports/RELEASE_NOTES.md) for ticket summaries.

![Licence](https://img.shields.io/github/license/decaf-ts/for-http.svg?style=plastic)
![GitHub language count](https://img.shields.io/github/languages/count/decaf-ts/for-http?style=plastic)
![GitHub top language](https://img.shields.io/github/languages/top/decaf-ts/for-http?style=plastic)

[![Build & Test](https://github.com/decaf-ts/for-http/actions/workflows/jest-coverage.yaml/badge.svg?event=pull_request)](https://github.com/decaf-ts/for-http/actions/workflows/jest-coverage.yaml)
[![CodeQL](https://github.com/decaf-ts/for-http/actions/workflows/codeql-analysis.yml/badge.svg)](https://github.com/decaf-ts/for-http/actions/workflows/codeql-analysis.yml)[![Snyk Analysis](https://github.com/decaf-ts/for-http/actions/workflows/snyk-analysis.yaml/badge.svg)](https://github.com/decaf-ts/for-http/actions/workflows/snyk-analysis.yaml)
[![Release](https://github.com/decaf-ts/for-http/actions/workflows/release-on-merge-pr.yml/badge.svg?event=pull_request)](https://github.com/decaf-ts/for-http/actions/workflows/release-on-merge-pr.yml)

![Open Issues](https://img.shields.io/github/issues/decaf-ts/for-http.svg)
![Closed Issues](https://img.shields.io/github/issues-closed/decaf-ts/for-http.svg)
![Pull Requests](https://img.shields.io/github/issues-pr-closed/decaf-ts/for-http.svg)
![Maintained](https://img.shields.io/badge/Maintained%3F-yes-green.svg)

![Forks](https://img.shields.io/github/forks/decaf-ts/for-http.svg)
![Stars](https://img.shields.io/github/stars/decaf-ts/for-http.svg)
![Watchers](https://img.shields.io/github/watchers/decaf-ts/for-http.svg)

![Node Version](https://img.shields.io/badge/dynamic/json.svg?url=https%3A%2F%2Fraw.githubusercontent.com%2Fdecaf-ts%2Ffor-http%2Fmaster%2Fpackage.json&label=Node&query=$.engines.node&colorB=blue)
![NPM Version](https://img.shields.io/badge/dynamic/json.svg?url=https%3A%2F%2Fraw.githubusercontent.com%2Fdecaf-ts%2Ffor-http%2Fmaster%2Fpackage.json&label=NPM&query=$.engines.npm&colorB=purple)

Documentation available [here](https://decaf-ts.github.io/for-http/)

Minimal size: 73 KB kb gzipped


# decaf-ts/for-http — Detailed Description

This package provides the HTTP integration layer for decaf-ts on both the client and server side.

## Package exports

| Subpath | Purpose |
|---|---|
| `@decaf-ts/for-http` | Core adapter, REST service/repository, prepared statements and pagination, HTTP errors, SSE event connector, and re-exports of the Axios adapter. |
| `@decaf-ts/for-http/axios` | `AxiosHttpAdapter`, `AxiosFlavour`, `AxiosFlags`, and `TaskResponseParser`. |
| `@decaf-ts/for-http/server` | Server primitives: route decorators, controller builders/factories, `AuthHandler`, request-to-context transformers, logging and gates, import-time `Adapter`/`Context` static overrides, and HTTP log parameter registrations. |
| `@decaf-ts/for-http/hooks` | Webhook engine: models, `@hook`, publisher/subscription/delivery/worker services, signature middleware; importing `/hooks` applies the import-time `Model.hooks` static override. |
| `@decaf-ts/for-http/hooks/utils` | Webhook helpers: `matchesTopic`, `signWebhookPayload`, `verifyWebhookSignature`, `computeNextAttempt`, `keyToTopic`. |

## Client side

- **`HttpConfig`** configures the adapter: `protocol`, `host`, optional `idInUrl`, `headers`, `parsers`, `events`, `eventsSubscription`, `eventsListenerPath`, `eventHeaderResolver`, and `eventsReconnect`.
- **`HttpFlags`** extends `AdapterFlags` with optional `headers`. Request headers can be supplied per call through a `Context` (`headers` slot); when `config.headers` is enabled (default), the context `correlationId` is also forwarded as `x-correlation-id`.
- **`HttpAdapter<CONF, CON, REQ, Q, C>`** is the abstract base:
  - `url(...)` builds `${protocol}://${host}/<kebab-table>[/<path params>][?<query>]` with URL encoding.
  - `prepare(...)`/`revert(...)` serialize and rehydrate models, preserving persistence metadata.
  - `create/read/update/delete` and `createAll/readAll/updateAll/deleteAll` are implemented on top of `toRequest(...)` and `request(...)`. Creates use `POST /<table>` unless `HttpConfig.idInUrl` is `true` (then `POST /<table>/<pk...>`); updates always use `PUT /<table>/<pk...>`. Bulk routes use the `/bulk` path.
  - `get/post/put/delete` provide typed simple request helpers returning `HttpResponse` (`code`, `data`, optional `error`).
  - `parseError(...)` maps HTTP statuses/client errors to decaf errors through `parseHttpError` and the error-name table.
  - `Statement()` returns `HttpStatement` (prepared statements only; raw query building/condition parsing throws `UnsupportedError`). `Paginator()` returns `HttpPaginator`, which pages prepared `findBy`/`listBy` queries through `pageBy`. `Sequence()`, `parseCondition()`, and raw `Statement.build` are unsupported by default.
  - `repository()` returns `RestService` as the default repository class.
- **`RestService<M, A, Q>`** is the default model-centric service for CRUD over HTTP. It disables validation/handlers and raw statements and forces prepared simple/complex queries.
- **`RestRepository<M, A, Q>`** enables repository decoration/query preparation before sending the request; use it when repository lifecycle logic matters.
- **`AxiosHttpAdapter`** implements the adapter with Axios (`Axios` client), `toRequest(...)`, response normalization/parsing, and error mapping.
- **`ServerEventConnector`** opens/caches one SSE stream per URL, fans normalized `[modelName, operation, id, payload]` events to listeners, ignores heartbeats, reconnects with exponential backoff, and closes when the last listener is removed. `HttpDispatcher` bridges adapter observations to that SSE stream (using `eventsListenerPath`, optional subscription mode, and `eventHeaderResolver` headers).

## Server side

- **Routing/controllers**: `route`, `get`, `post`, `put`, `patch`, `del`, `ServerControllerBuilder`/`ServerMethodBuilder`, and `ModelControllerFactory`. The factory derives CRUD, bulk, statement, `listBy`/`paginateBy`, `find*`/`page`, complex query and grouping routes from model metadata. Config flags: `idInUrl`, `allowStatementlessQuery` (default `true`), `allowGroupingQueries` (default `true`; boolean or per-query flags), `allowBulkStatement` (default `true`; boolean or per-operation flags), and `auth` (`public`, `roles`, `namespaces`, `skipModelRoles`, `skipModelNamespaces`). Composed primary keys get fallback routes for legal key shapes (including `@composed(..., filterEmpty)`).
- **Auth**: `AuthHandler<EC, C, D>` is the framework-agnostic base. Concrete handlers implement `requestFromContext`, `extractFromRequest`, and `isPublicRequest`; optionally override `parseFromRequest`, `validateAuth`, `bindToContext`, role/namespace getters, and `validate`. `authorize(...)` resolves roles/namespaces from `@roles`/`@namespace` metadata and passes the request context last. `inspect`/`prime` verify before binding and record `verified`.
- **Transformers and server statics**: `RequestToContextTransformer` and `requestToContextTransformer(flavour)` register a transformer per adapter flavour. `RamTransformer` maps context `user` to `{ UUID: user, overrides: {} }` and registers itself for the `ram` flavour at import time. Importing `@decaf-ts/for-http/server` applies the static import-time contract: it assigns the single-owner `Adapter.transformerFor`, `Adapter.flavoursToTransform`, and defensive `Context.prototype.toResponse` helpers, registers `RamTransformer`, and registers the `ip`, `sessionId`, and `sessionType` HTTP log parameter renderers. No separate setup step is required. Importing `@decaf-ts/for-http/hooks` assigns `Model.hooks` at import time. `@decaf-ts/for-nest` and `@decaf-ts/for-express` consume these single-owner statics through `@decaf-ts/for-http/server` without duplicate patching.
- **Webhooks**: `@hook` marks models for event publishing. Three persistence models (`WebhookSubscription`, `WebhookEventRecord`, `WebhookDelivery`) back `WebhookSubscriptionService`, `WebhookPublisherService`, `WebhookDeliveryService` (polling or synchronous delivery), and `WebhookSignatureMiddleware`. Payloads are signed with HMAC-SHA256 and retried with exponential backoff (30s, 1m, 2m, ... capped at 30m; default 12 attempts). `WebhookDeliveryService.initialize()` registers the three webhook models with the adapter's alias (or `HookKey`) via `uses(...)` and calls `adapter.registerModel(model)` before `client.initialize(ctx)`, so adapters with model-registration index lifecycles include the webhook indexes during initialization; the optional post-initialize callback remains supported. The models declare corrected composite indexes (`eventId`/`topic`/`active` start their own field followed by `["createdAt", "id"]`; `status` composes with `["nextAttemptAt"]` for due-delivery queries) plus `id` self-indexes on `WebhookDelivery` and `WebhookEventRecord` for fallback id queries. The CouchDB index planner's strict-equality rules then select self-indexes where the composite is not valid for the actual query (e.g. due-delivery `status $in` selects `nextAttemptAt`, and an event-topic sort on `createdAt` alone selects `createdAt`; trailing `id` selects `[topic, createdAt, id]`).
- **Errors**: HTTP-specific errors (`MethodNotAllowedError`, `NotAcceptableError`, `RequestTimeoutError`, `PayloadTooLargeError`, `UnsupportedMediaTypeError`, `TooManyRequestsError`, `BadGatewayError`, `GatewayTimeoutError`) plus `parseHttpError` satisfy the shared contract with the decaf server integrations.

## Flow overview

1. Instantiate a concrete adapter (normally `AxiosHttpAdapter`) with an `HttpConfig`.
2. Resolve a repository/service for a model (`RestService` by default, or `RestRepository`/`Repository.forModel`).
3. Call CRUD or bulk methods, or raw helpers; pass a `Context` last to carry headers, correlation id, flags, and logging state.
4. On the server side, import `@decaf-ts/for-http/server` (which applies the server static overrides on load), generate controllers with `ModelControllerFactory` (or build them manually), authorize with an `AuthHandler`, and optionally expose SSE events and webhook delivery.


# How to Use decaf-ts/for-http

Below are concise, non-repeating examples demonstrating how to use each public element of this library. All code samples are valid TypeScript.

Note: Examples assume your models are decorated with decaf-ts metadata (e.g., table names and primary keys) through @decaf-ts/decorator-validation and @decaf-ts/db-decorators. For brevity, model decoration details are omitted.

## Runtime statics and introspection

`@decaf-ts/for-http/server` applies its static import-time contract when
imported: it assigns `Adapter.transformerFor`, `Adapter.flavoursToTransform`,
and `Context.prototype.toResponse`, registers `RamTransformer` for the `ram`
flavour, and registers the `ip`, `sessionId`, and `sessionType` HTTP log
parameter renderers. `@decaf-ts/for-http/hooks` assigns `Model.hooks` at import
time. No separate setup step is required; the root, server, hooks, transformer,
logging, and gate entries are declared in `package.json#sideEffects`.

```ts
import { Model } from "@decaf-ts/decorator-validation";
import { Adapter } from "@decaf-ts/core";
import { requestToContextTransformer } from "@decaf-ts/for-http/server";
import "@decaf-ts/for-http/server";
import "@decaf-ts/for-http/hooks";

const hooks = Model.hooks(User);
const transformer = Adapter.transformerFor(adapter);
const flavours = Adapter.flavoursToTransform();
// context.toResponse(res) augments and returns the transport response object
const response = context.toResponse(res);

// Register a custom transformer for an adapter flavour at import time
requestToContextTransformer("custom")(MyTransformer);
```

Importing the package root (`@decaf-ts/for-http`) loads `@decaf-ts/core`, so
core static overrides are present, and registers the package version with
`Metadata.registerLibrary`. The server primitives live under
`@decaf-ts/for-http/server` and apply their own static overrides on import.

## Types: HttpConfig and HttpFlags

Description: Define the connection configuration, event options, and per-request headers.

```ts
import { HttpConfig, HttpFlags } from "@decaf-ts/for-http";

const config: HttpConfig = {
  protocol: "https",
  host: "api.example.com",
  // optional transport switches
  idInUrl: false, // create uses POST /<table> unless true (POST /<table>/<pk...>)
  headers: true, // forward context correlationId as x-correlation-id
  events: true,
  eventsSubscription: false,
  eventsListenerPath: "/events",
  eventHeaderResolver: () => ({ Authorization: "Bearer <token>" }),
  eventsReconnect: { delayMs: 1000, maxDelayMs: 30000 },
};

// Request headers travel in the Context `headers` slot (typed as HttpFlags).
// `HttpFlags` extends AdapterFlags, so a full literal is normally produced by
// Context creation rather than written by hand.
const requestFlags: Partial<HttpFlags> = {
  headers: {
    Authorization: "Bearer <token>",
  },
};
```

`HttpRequestOptions` supports `timeout`, `headers`, `params`, `baseURL`, `responseType`, `auth`, `signal`, `transformRequest`, `transformResponse`, `validateStatus`, `includeCredentials`, and `withCredentials`.

## Adapter: AxiosHttpAdapter

Description: Ready-to-use HTTP adapter based on Axios.

```ts
import { AxiosHttpAdapter } from "@decaf-ts/for-http/axios";
import { HttpConfig } from "@decaf-ts/for-http";

const config: HttpConfig = { protocol: "https", host: "api.example.com" };
const adapter = new AxiosHttpAdapter(config, "api"); // optional alias
```

## Simple request helpers and options

Description: Use adapter-level `get/post/put/delete` helpers for raw endpoint calls. Each helper returns an `HttpResponse` (`code`, `data`, optional `error`) and maps failures through `parseError`.

```ts
import { AxiosHttpAdapter } from "@decaf-ts/for-http/axios";
import { HttpRequestOptions } from "@decaf-ts/for-http";

const adapter = new AxiosHttpAdapter({ protocol: "https", host: "api.example.com" });

const opts: HttpRequestOptions = {
  timeout: 3000,
  headers: { Authorization: "Bearer <token>" },
  includeCredentials: true, // mapped to axios withCredentials
  validateStatus: (status) => status < 500,
};

const users = await adapter.get<{ id: string }[]>("/v1/users", opts);
console.log(users.code, users.data);

const created = await adapter.post("/v1/users", { name: "Alice" }, opts);
const updated = await adapter.put("/v1/users/u1", { name: "Alice A." }, opts);
const removed = await adapter.delete("/v1/users/u1", opts);
```

## Service: RestService

Description: Lightweight, model-centric service that delegates CRUD and bulk operations to the adapter.

```ts
import { column, pk, table } from "@decaf-ts/core";
import { Model, model, type ModelArg } from "@decaf-ts/decorator-validation";
import { RestService } from "@decaf-ts/for-http";
import { AxiosHttpAdapter } from "@decaf-ts/for-http/axios";

@table("users")
@model()
class User extends Model {
  @pk() id!: string;
  @column() name!: string;

  constructor(arg?: ModelArg<User>) {
    super(arg);
  }
}

const adapter = new AxiosHttpAdapter({ protocol: "https", host: "api.example.com" });
const users = new RestService(adapter, User);

const created = await users.create(new User({ id: "u1", name: "Alice" }));
const found = await users.read("u1");
const updated = await users.update(new User({ id: "u1", name: "Alice Cooper" }));
const removed = await users.delete("u1");

// Bulk operations use the /bulk path
const many = await users.createAll([
  new User({ id: "u2", name: "Bob" }),
  new User({ id: "u3", name: "Carol" }),
]);
const foundMany = await users.readAll(["u2", "u3"]);
const updatedMany = await users.updateAll([
  new User({ id: "u2", name: "Bobby" }),
  new User({ id: "u3", name: "Caroline" }),
]);
const removedMany = await users.deleteAll(["u2", "u3"]);
```

`RestService` disables validation and repository handlers, disables raw statements, and forces prepared simple/complex queries.

## Repository: RestRepository

Description: Use this when you need decaf-ts repository decoration, query preparation, or repository lifecycle logic before hitting the HTTP backend.

```ts
import { RestRepository } from "@decaf-ts/for-http";
import { AxiosHttpAdapter } from "@decaf-ts/for-http/axios";
import { HttpConfig } from "@decaf-ts/for-http";
import { Model, model, type ModelArg } from "@decaf-ts/decorator-validation";
import { column, OrderDirection, pk, table } from "@decaf-ts/core";

@table("products")
@model()
class Product extends Model {
  @pk() id!: number;
  @column() title!: string;

  constructor(arg?: ModelArg<Product>) {
    super(arg);
  }
}

const cfg: HttpConfig = { protocol: "https", host: "store.example.com" };
const http = new AxiosHttpAdapter(cfg);
const products = new RestRepository(http, Product);

const product = await products.read(101);
const found = await products.findBy("title", "Widget");
const page = await products.paginateBy("title", OrderDirection.ASC, {
  offset: 1,
  limit: 10,
});
```

`RestRepository` also exposes `url(...)` and prepared-statement helpers (`findBy`, `findOneBy`, `find`, `page`, `listBy`, `paginateBy`, `countOf`, `maxOf`, `minOf`, `avgOf`, `sumOf`, `distinctOf`, `groupOf`) that call `adapter.toRequest(query, ctx)`.

## Passing headers via context

Description: Supply per-call headers and correlation ids in a `Context` passed as the last argument.

```ts
import { Context } from "@decaf-ts/core";
import { RestService } from "@decaf-ts/for-http";
import { AxiosHttpAdapter } from "@decaf-ts/for-http/axios";
import { Model, model, type ModelArg } from "@decaf-ts/decorator-validation";
import { column, pk, table } from "@decaf-ts/core";

@table("users")
@model()
class User extends Model {
  @pk() id!: string;
  @column() name!: string;

  constructor(arg?: ModelArg<User>) {
    super(arg);
  }
}

const adapter = new AxiosHttpAdapter({ protocol: "https", host: "api.example.com" });
const users = new RestService(adapter, User);

const ctx = new Context().accumulate({
  headers: { Authorization: "Bearer <token>" },
  correlationId: "req-123", // sent as x-correlation-id when config.headers is enabled
});

const user = await users.read("u1", ctx);
```

`HttpConfig.parsers` callbacks run against responses during `request(...)`; `TaskResponseParser` from `@decaf-ts/for-http/axios` reads the `x-pending-task` response header into context pending tasks.

## Auth handler contract

`@decaf-ts/for-http` exposes the framework-agnostic `AuthHandler<EC, C, D>` base class used by the Nest and Express integrations and any other platform-specific auth bridge.

Use `AuthHandler` when you need to:

- extract a user identity, roles, namespaces, and organization from a platform execution context
- validate route-level and model-level roles
- validate route-level and model-level namespace scopes
- bind the resulting auth data onto a request context for downstream decorators and services

`namespace(...)` from `@decaf-ts/integrations/nest` attaches namespace metadata. `AuthHandler` reads that metadata the same way it reads `@roles(...)` metadata, but the two are separate claim sets:

- roles satisfy role checks
- namespaces satisfy namespace checks

`@RequireNamespaces(...)` in `for-nest` / `for-express` sets the route-level namespace metadata consumed by this base class.

```ts
import {
  AuthHandler,
  type AuthData,
  type AuthRequestLike,
} from "@decaf-ts/for-http/server";
import { Context, AuthorizationError, type ContextualArgs } from "@decaf-ts/core";
import { Metadata } from "@decaf-ts/decoration";
import { namespace } from "@decaf-ts/integrations/nest";
import { Model, type ModelArg } from "@decaf-ts/decorator-validation";

@namespace(["tenant:acme"])
class Product extends Model {
  constructor(arg?: ModelArg<Product>) {
    super(arg);
  }
}

class MyAuthHandler extends AuthHandler<
  { getHeader(name: string): string | undefined },
  Context,
  AuthData
> {
  constructor() {
    super();
  }

  protected requestFromContext(
    ctx: { getHeader(name: string): string | undefined }
  ): AuthRequestLike {
    return { headers: { authorization: ctx.getHeader("authorization") } };
  }

  protected extractFromRequest(request: AuthRequestLike): AuthData {
    const token = request.headers?.authorization as string | undefined;
    if (!token) throw new AuthorizationError("Unauthenticated");
    return { user: token, roles: ["reader"], namespaces: ["tenant:acme"], verified: true };
  }

  protected override isPublicRequest(request: AuthRequestLike): boolean {
    return request.path === "/health";
  }

  protected override bindToContext(ctx: Context, data: AuthData): void {
    ctx.accumulate({
      ...data,
      UUID: data.user,
    });
  }

  protected override async validate(
    data: AuthData,
    routeRoles: string[] | undefined,
    routeNamespaces: string[] | undefined,
    skipModelNamespaces: boolean | undefined,
    model: string | import("@decaf-ts/decoration").Constructor,
    ...args: ContextualArgs<Context>
  ): Promise<void> {
    await super.validate(
      data,
      routeRoles,
      routeNamespaces,
      skipModelNamespaces,
      model,
      ...args
    );
  }
}
```

`requestFromContext`, `extractFromRequest`, and `isPublicRequest` are abstract and must be implemented. When you override `validate`, keep the trailing `Context` argument last; the base class uses it to resolve logging/contextual state. `authorize(executionContext, model, requiredRoles, requiredNamespaces?, skipModelNamespaces?, ...args)` expects the request `Context` as the last contextual argument (e.g. `authorize(ec, Model, roles, undefined, undefined, ctx)`). `inspect(request, ctx)`/`prime(request, ctx)` parse, verify, and only then bind the context; verification failures mark `verified: false` and rethrow.

## Subclassing: Custom HttpAdapter

Description: Implement a custom adapter for a different HTTP client. `HttpAdapter` already implements `prepare`/`revert`, URL building, CRUD/bulk operations, and the `get/post/put/delete` helpers; a subclass needs to provide `getClient()`, `toRequest(...)`, and `request(...)` (and can override `parseError(...)`).

```ts
import {
  HttpAdapter,
  HttpConfig,
  HttpFlags,
  HttpRequestOptions,
} from "@decaf-ts/for-http";
import {
  Context,
  MaybeContextualArg,
  PersistenceKeys,
  PreparedStatement,
} from "@decaf-ts/core";
import { BaseError } from "@decaf-ts/db-decorators";

type MyRequestConfig = {
  method: "GET" | "POST" | "PUT" | "DELETE";
  url: string;
  data?: unknown;
  headers?: Record<string, string>;
};

class MyClient {
  async request<T>(config: MyRequestConfig): Promise<T> {
    // Bridge to your HTTP client here.
    return ({} as T);
  }
}

class MyHttpAdapter extends HttpAdapter<
  HttpConfig,
  MyClient,
  MyRequestConfig,
  PreparedStatement<any>,
  Context<HttpFlags>
> {
  constructor(config: HttpConfig, alias?: string) {
    super(config, "my-client", alias);
  }

  protected override getClient(): MyClient {
    return new MyClient();
  }

  override toRequest(
    queryOrContextOrMethod: any,
    contextOrUrl?: any,
    data?: unknown,
    options?: HttpRequestOptions
  ): MyRequestConfig {
    if (typeof queryOrContextOrMethod === "string") {
      return {
        method: queryOrContextOrMethod,
        url: contextOrUrl as string,
        data,
        headers: options?.headers,
      };
    }

    const query =
      queryOrContextOrMethod instanceof Context
        ? undefined
        : (queryOrContextOrMethod as PreparedStatement<any>);
    const context =
      queryOrContextOrMethod instanceof Context
        ? (queryOrContextOrMethod as Context<HttpFlags>)
        : (contextOrUrl as Context<HttpFlags> | undefined);

    return {
      method: "GET",
      url: query
        ? this.url(
            query.class,
            [PersistenceKeys.STATEMENT, query.method, ...(query.args || [])],
            query.params as any
          )
        : "",
      headers: context ? this.toHeaders(context) : {},
    };
  }

  override async request<V>(
    details: MyRequestConfig,
    ...args: MaybeContextualArg<Context<HttpFlags>>
  ): Promise<V> {
    return this.client.request<V>(details);
  }

  override parseError<E extends BaseError>(err: Error, ...args: any[]): E {
    return HttpAdapter.parseError(err, ...args);
  }
}
```

Notes:
- The constructor's second argument is the flavour (e.g. `"my-client"`); an optional alias is third.
- `this.client` lazily calls `getClient()`.
- `HttpAdapter.parseError` is a static helper; the concrete subclass must implement the instance `parseError` that `get/post/put` call (delegate to the static helper). `AxiosHttpAdapter.parseError` delegates to the static helper.

## Task Engine & Migration tips

`HttpAdapter` instances slot into `MigrationService.migrateAdapters` just like any other adapter. Provide per-flavour handlers when running migrations so the system can persist the last seen version (a file, another database, or a remote endpoint). When `taskMode` is enabled, spin up a separate `RamAdapter` for the `TaskService` (its alias must never match a migrating adapter), then call `MigrationService.migrateAdapters([...], { taskMode: true, taskService, handlers: {...}})` and use `migration.track()` to wait on each version.

```ts
const handlers = {
  http: {
    async retrieveLastVersion() {
      return await versionStore.read("http");
    },
    async setCurrentVersion(version: string) {
      await versionStore.write("http", version);
    },
  },
};

const migrations = await MigrationService.migrateAdapters([httpAdapter], {
  flavours: ["http"],
  toVersion: "1.1.0",
  taskMode: true,
  taskService,
  handlers,
});
for (const migration of migrations) {
  await migration.track();
}
```

`setCurrentVersion` runs after every fully applied version (once at the end when running inline, immediately after each tracked task in `taskMode`), so the recorded `currentVersion` always equals the last completed hop and `retrieveLastVersion` can skip it on restart. Failures leave the version unchanged; call `MigrationService.retry(taskId)` to reset the `TaskModel` to `PENDING`, clear the error/lease metadata, and rerun the pending version without touching already finished ones.

Control ordering through `@migration`: the `reference` string is your log-level semver label, `precedence` lets you force ordering between migrations sharing the same version/flavour, `flavour` restricts execution to specific adapters, and `rules` are async predicates that can skip a migration when its prerequisites are missing.

## Webhook Engine

The webhook engine is a complete publish/subscribe system that delivers HTTP notifications to external endpoints when model data changes. It supports topic-based subscriptions, HMAC-SHA256 payload signing, exponential backoff retries, and two delivery modes (polling and synchronous).

### Architecture Overview

```
Model Change (create/update/delete)
        │
        ▼
   Adapter Observer
        │
        ▼
  WebhookObserver (filters by topic)
        │
        ▼
  WebhookPublisherService
        │
        ├── Creates WebhookEventRecord (one per change)
        └── Creates WebhookDelivery rows (one per matching subscription)
              │
              ▼
        WebhookDeliveryService
              │
    ┌─────────┴──────────┐
    │ POLLING mode        │ SYNCHRONOUS mode
    │ pollLoop → tick →   │ refresh() → processMany()
    │ processBatch()      │ (immediate delivery)
    └────────────────────┘
              │
              ▼
        processOne() → HTTP POST to subscription URL
              │
              ├── Success → status=COMPLETED
              └── Failure → status=FAILED, schedule retry
```

### Models

Three persistence models store the webhook state. All use UUID primary keys and are decorated with standard decaf-ts column/index/table decorators.

Index declarations are tuned for the engine's queries: `WebhookDelivery.eventId` and `topic` each pair their own field with `["createdAt", "id"]`, `WebhookDelivery.status` composes with `["nextAttemptAt"]`, and `id` self-indexes cover fallback id lookups on `WebhookDelivery` and `WebhookEventRecord`. `WebhookSubscription.active` pairs with `["createdAt", "id"]` and `WebhookEventRecord.topic` pairs with `["createdAt", "id"]`. Compositions start after the indexed field so generated index fields are never duplicated; `generateIndexes` rejects duplicate generated fields with `IndexError`. At query time the CouchDB index planner applies its CouchDB-validity filter: the due-delivery query's `status $in [...]` is not strict equality before `orderBy("nextAttemptAt")`, so the planner selects the `nextAttemptAt` self-index instead of `[status, nextAttemptAt]`; an event-topic query sorted only by `createdAt` selects the `createdAt` self-index, while adding `id` as a trailing sort selects `[topic, createdAt, id]`.

#### WebhookSubscription (`webhook_subscriptions` table)

Represents an external endpoint subscribed to one or more topics.

| Field       | Type          | Required | Description                                               |
|-------------|---------------|----------|-----------------------------------------------------------|
| `id`        | string (UUID) | yes      | Primary key                                               |
| `topic`     | string        | yes      | Topic pattern, e.g. `product.created`, `product.*`, `*.*` |
| `url`       | string        | yes      | Target URL for HTTP POST delivery                         |
| `secret`    | string        | yes      | HMAC secret used to sign payloads                         |
| `active`    | boolean       | yes      | Whether this subscription receives deliveries             |
| `createdAt` | Date          | auto     | Creation timestamp                                        |
| `updatedAt` | Date          | auto     | Last update timestamp                                     |

#### WebhookEventRecord (`webhook_events` table)

Represents a single model change event that may be delivered to multiple subscriptions.

| Field                 | Type            | Required | Description                             |
|-----------------------|-----------------|----------|-----------------------------------------|
| `id`                  | string (UUID)   | yes      | Primary key                             |
| `topic`               | string          | yes      | Full topic, e.g. `product.created`      |
| `model`               | string          | yes      | Model name                              |
| `action`              | string          | yes      | Action: `created`, `updated`, `deleted` |
| `entityId`            | string          | yes      | ID of the changed entity                |
| `payload`             | string (JSON)   | yes      | JSON-serialized `WebhookEnvelope`       |
| `status`              | `WebhookStatus` | yes      | `pending`, `completed`, `failed`        |
| `deliveriesTotal`     | number          | yes      | Total deliveries created                |
| `deliveriesSucceeded` | number          | no       | Count of successful deliveries          |
| `deliveriesFailed`    | number          | no       | Count of permanently failed deliveries  |
| `nextAttemptAt`       | Date            | yes      | Next scheduled delivery attempt         |
| `createdAt`           | Date            | auto     | Creation timestamp                      |
| `updatedAt`           | Date            | auto     | Last update timestamp                   |

#### WebhookDelivery (`webhook_deliveries` table)

Represents a single delivery attempt to one subscription endpoint.

| Field            | Type            | Required | Description                                    |
|------------------|-----------------|----------|------------------------------------------------|
| `id`             | string (UUID)   | yes      | Primary key                                    |
| `eventId`        | string          | yes      | FK to `WebhookEventRecord.id`                  |
| `subscriptionId` | string          | yes      | FK to `WebhookSubscription.id`                 |
| `topic`          | string          | yes      | Delivery topic                                 |
| `targetUrl`      | string          | yes      | Destination URL                                |
| `secret`         | string          | yes      | HMAC secret (copied from subscription)         |
| `attempts`       | number          | yes      | Number of delivery attempts made               |
| `maxAttempts`    | number          | yes      | Maximum retry attempts (default 12)            |
| `nextAttemptAt`  | Date            | yes      | Next scheduled retry                           |
| `lastAttemptAt`  | Date            | no       | Last attempt timestamp                         |
| `responseStatus` | number          | no       | HTTP status code received                      |
| `responseBody`   | string          | no       | Response body (truncated to 50KB)              |
| `errorMessage`   | string          | no       | Error message if failed                        |
| `status`         | `WebhookStatus` | yes      | `pending`, `processing`, `completed`, `failed` |
| `createdAt`      | Date            | auto     | Creation timestamp                             |
| `updatedAt`      | Date            | auto     | Last update timestamp                          |

### Enums

```ts
enum WebhookStatus {
  PENDING = "pending",
  COMPLETED = "completed",
  FAILED = "failed",
  PROCESSING = "processing",
}

enum WebhookDeliveryMode {
  POLLING = "polling",
  SYNCHRONOUS = "synchronous",
}
```

### Decorator: `@hook`

Marks a model for webhook observation. Only models decorated with `@hook` generate webhook events on create/update/delete.

```ts
import { hook } from "@decaf-ts/for-http/hooks";
import { OperationKeys } from "@decaf-ts/db-decorators";
import { Model, model, type ModelArg } from "@decaf-ts/decorator-validation";
import { table, pk, column } from "@decaf-ts/core";

@table("products")
@model()
@hook() // defaults to [CREATE, UPDATE, DELETE]
export class Product extends Model {
  @pk() id!: string;
  @column() name!: string;

  constructor(arg?: ModelArg<Product>) {
    super(arg);
  }
}

// Limit to specific operations
@table("audit_logs")
@model()
@hook([OperationKeys.CREATE, OperationKeys.DELETE])
export class AuditLog extends Model {
  @pk() id!: string;
  @column() message!: string;

  constructor(arg?: ModelArg<AuditLog>) {
    super(arg);
  }
}
```

The decorator generates topics from the model name and operations:
- `Product` with `[CREATE, UPDATE, DELETE]` → `product.created`, `product.updated`, `product.deleted`
- Setting `allowWildcard: true` on the delivery config adds a `product.*` wildcard topic to the observed topic list

### Topic Matching

Topics follow the `<entity>.<action>` pattern. Subscriptions can use wildcards:

| Subscription Topic | Matches                             |
|--------------------|-------------------------------------|
| `product.created`  | Only `product.created` events       |
| `product.*`        | All events for the `product` entity |
| `*.*`              | All events for all entities         |

### Services

#### WebhookDeliveryService

The core engine that manages the delivery lifecycle. Initialized with a `DeliveryServiceConfig` and an adapter for persistence.

```ts
import { WebhookDeliveryService, WebhookDeliveryMode } from "@decaf-ts/for-http/hooks";
import { AxiosHttpAdapter } from "@decaf-ts/for-http/axios";
import { NanoAdapter } from "@decaf-ts/for-nano";
import { Context } from "@decaf-ts/core";

const ctx = new Context().accumulate({
  operation: "init",
  headers: {},
  overrides: {},
});

const deliveryService = new WebhookDeliveryService<NanoAdapter>();

// boot() registers the webhook models with the adapter (applying the alias and calling
// adapter.registerModel before client.initialize), runs the optional callback, and
// auto-starts when config.autoStart is true. Adapters with an index lifecycle therefore
// create the webhook indexes during initialization without a manual callback.
await deliveryService.boot({
  adapter: NanoAdapter,           // Adapter constructor or instance
  config: { ... },                // Adapter configuration (when passing a constructor)
  httpAdapter: AxiosHttpAdapter,  // For sending HTTP POST to endpoints
  httpConfig: { protocol: "http", host: "localhost:3000" },
  mode: WebhookDeliveryMode.POLLING,
  autoStart: false,               // Don't auto-start the polling loop
  models: [Product],              // Models to observe
  flavours: ["nano"],             // Adapter flavours to observe
  batchSize: 10,                  // Deliveries per batch
  pollIntervalMs: 100,            // Poll interval in ms
  gracefulShutdownMsTimeout: 30_000, // Max wait for in-flight deliveries on shutdown
  allowWildcard: true,            // Add `model.*` topics to the observed list
  callback: async (adapter) => {  // Optional post-init hook for custom adapter setup
    console.log("webhook delivery ready", adapter.alias);
  },
}, ctx);

// Start the delivery engine (required when autoStart is false)
await deliveryService.start(ctx);

// Manually process a batch (useful in tests or manual mode)
const processed = await deliveryService.processBatch(10, ctx);

// Replay a failed event (resets all its deliveries)
await deliveryService.replayEvent(eventId, ctx);

// Graceful shutdown — stops polling, waits for in-flight deliveries
await deliveryService.stop(ctx);
```

`boot()` is the public entry point (it wraps the `initialize()` implementation on `ClientBasedService`).

**Delivery modes:**
- `POLLING`: A background loop claims and processes due deliveries every `pollIntervalMs`. Suitable for most production setups.
- `SYNCHRONOUS`: Deliveries happen inline during the model operation. The `WebhookDeliveryService` observes model changes directly and calls `processMany()` immediately. No polling loop runs.

**Graceful shutdown:**
- `stop()` sets `polling = false`, aborts the `AbortController` (breaking the poll loop), stops observing model changes, and waits for `running` to become `false`.
- If in-flight deliveries don't finish within `gracefulShutdownMsTimeout` (default 30s), it logs an error and resolves so the process can exit.
- `shutdown()` calls `stop()` first, then shuts down the persistence client.
- The currently executing `processOne()` HTTP POST (10s timeout) is allowed to complete; subsequent deliveries in the batch are skipped.

#### WebhookPublisherService

Creates `WebhookEventRecord` and `WebhookDelivery` rows when a model change occurs. Called internally by `WebhookObserver`; you typically don't interact with it directly, but you can publish custom events:

```ts
import { WebhookPublisherService } from "@decaf-ts/for-http/hooks";

const publisher = new WebhookPublisherService();

await publisher.publish({
  entity: "order",
  action: "created",
  entityId: "order-123",
  payload: { id: "order-123", total: 99.99 },
}, ctx);
```

The publisher:
1. Queries all active subscriptions
2. Matches subscriptions to the event topic
3. Creates a `WebhookEventRecord` (status `PENDING` if matches found, `COMPLETED` otherwise)
4. Creates one `WebhookDelivery` per matching subscription

#### WebhookSubscriptionService

CRUD service for `WebhookSubscription` with convenience methods:

```ts
import { WebhookSubscriptionService, WebhookSubscription } from "@decaf-ts/for-http/hooks";

const subService = new WebhookSubscriptionService();

// Create a subscription (active defaults to true)
const sub = await subService.create(
  new WebhookSubscription({
    topic: "product.*",
    url: "https://example.com/webhooks",
    secret: "my-hmac-secret",
    active: true,
  }),
  ctx
);

// List active subscriptions
const active = await subService.list(ctx);

// List all subscriptions (including inactive)
const all = await subService.listAll(ctx);

// Deactivate / reactivate
await subService.deactivate(sub.id, ctx);
await subService.reactivate(sub.id, ctx);
```

### Delivery HTTP Payload

Each delivery sends an HTTP POST to the subscription's `targetUrl` with:

**Headers:**
| Header | Description |
|--------|-------------|
| `content-type` | `application/json` |
| `x-webhook-id` | The event ID |
| `x-webhook-topic` | The topic (e.g. `product.created`) |
| `x-webhook-signature` | HMAC-SHA256 hex digest of the payload body |

**Body:** The JSON-serialized `WebhookEnvelope`:
```json
{
  "id": "evt-uuid",
  "topic": "product.created",
  "entity": "product",
  "action": "created",
  "entityId": "prod-123",
  "occurredAt": "2026-01-01T00:00:00.000Z",
  "payload": { ... }
}
```

### Signature Verification (Receiver Side)

Use `verifyWebhookSignature` to validate incoming webhook deliveries:

```ts
import { verifyWebhookSignature } from "@decaf-ts/for-http/hooks";

const isValid = verifyWebhookSignature(
  subscriptionSecret,  // The shared secret
  rawBody,             // The raw request body string
  signatureHeader      // The x-webhook-signature header value
);
```

Or use the built-in middleware:

```ts
import { WebhookSignatureMiddleware } from "@decaf-ts/for-http/hooks";

const middleware = new WebhookSignatureMiddleware({
  headerNames: {
    signature: "x-webhook-signature",
    webhookId: "x-webhook-id",
    topic: "x-webhook-topic",
  },
  logging: {
    enabled: true,
    level: "info",
    includePayloadHash: true,
  },
});

// In an Express-style handler:
await middleware.verify(req, res, next);
```

The middleware:
1. Extracts the signature from the configured header (supports `hmac-sha256=`, `sha256=`, or raw hex)
2. Looks up the subscription by matching the request URL to `WebhookSubscription.url`
3. Verifies the HMAC-SHA256 signature using `timingSafeEqual` (constant-time comparison)
4. Returns `400` when the signature header is missing or malformed, and `401` when the subscription is unknown or the signature does not match

### Retry Strategy

Failed deliveries use exponential backoff:

| Attempt | Delay           |
|---------|-----------------|
| 1       | 30s             |
| 2       | 1min            |
| 3       | 2min            |
| 4       | 4min            |
| 5       | 8min            |
| 6       | 16min           |
| ...     | capped at 30min |

After `maxAttempts` (default 12) the delivery is marked `FAILED` permanently. The event status is recalculated after each delivery:
- All deliveries `COMPLETED` → event `COMPLETED`
- Some deliveries still pending/retrying → event `PENDING`
- All deliveries `FAILED` (exhausted retries) → event `FAILED`

### NestJS Integration (for-nest)

In a NestJS application, use `DecafWebhookModule` which auto-generates CRUD controllers for the three webhook models plus action endpoints:

```ts
import { DecafWebhookModule } from "@decaf-ts/for-nest/webhooks";
import { RamAdapter } from "@decaf-ts/core/ram";
import { RamTransformer } from "@decaf-ts/for-http/server";

@Module({
  imports: [
    await DecafWebhookModule.forRootAsync({
      conf: [
        [RamAdapter, { UUID: "webhook-user" }, new RamTransformer()],
      ],
      webhookApiPath: "webhooks", // default
      initialization: async () => { /* optional post-boot logic */ },
      handlers: [MyRequestHandler], // optional DecafRequestHandler[]
    }),
  ],
})
export class AppModule {}
```

Note: the webhook module is exposed from the `@decaf-ts/for-nest/webhooks` subpath, not from the package root.

This registers:
- **CRUD controllers** for `WebhookSubscription`, `WebhookEventRecord`, and `WebhookDelivery` (auto-generated via `FromModelController`)
- **Action endpoints:**
  - `POST /webhooks/webhook-subscriptions/:id/deactivate` — deactivate a subscription
  - `POST /webhooks/webhook-subscriptions/:id/reactivate` — reactivate a subscription
  - `POST /webhooks/webhook-events/:id/replay` — replay all deliveries for an event
- All routes are prefixed with `webhookApiPath` (default `webhooks`)

### Full Example (Standalone)

```ts
import {
  WebhookDeliveryService,
  WebhookSubscriptionService,
  WebhookSubscription,
  WebhookDeliveryMode,
  hook,
} from "@decaf-ts/for-http/hooks";
import { AxiosHttpAdapter } from "@decaf-ts/for-http/axios";
import { RamAdapter, RamFlavour } from "@decaf-ts/core/ram";
import { column, Context, pk, Repository, table } from "@decaf-ts/core";
import { Model, model, type ModelArg } from "@decaf-ts/decorator-validation";
import { OperationKeys } from "@decaf-ts/db-decorators";

const ctx = new Context();

// 1. Define a model with @hook
@table("products")
@model()
@hook([OperationKeys.CREATE, OperationKeys.UPDATE, OperationKeys.DELETE])
class Product extends Model {
  @pk() id!: string;
  @column() name!: string;

  constructor(arg?: ModelArg<Product>) {
    super(arg);
  }
}

// 2. Set up the delivery service
const deliveryService = new WebhookDeliveryService<RamAdapter>();
await deliveryService.boot({
  adapter: RamAdapter,
  config: { UUID: "webhook-user" },
  httpAdapter: AxiosHttpAdapter,
  httpConfig: { protocol: "http", host: "localhost:9090" },
  mode: WebhookDeliveryMode.POLLING,
  autoStart: true,
  models: [Product],
  flavours: [RamFlavour],
  batchSize: 10,
  pollIntervalMs: 500,
  gracefulShutdownMsTimeout: 30_000,
  allowWildcard: true,
}, ctx);

// 3. Create a subscription
const subService = new WebhookSubscriptionService();
await subService.create(
  new WebhookSubscription({
    topic: "product.*",
    url: "https://my-app.com/hooks/product",
    secret: "super-secret",
    active: true,
  }),
  ctx
);

// 4. Create a product — this triggers a webhook event
const productRepo = Repository.forModel(Product);
await productRepo.create(new Product({ id: "p1", name: "Widget" }), ctx);

// 5. The polling loop picks up the delivery and POSTs to the subscription URL
//    (happens automatically when autoStart is true)

// 6. Graceful shutdown
await deliveryService.stop(ctx);
await deliveryService.shutdown(ctx);
```

## Server controllers

Description: Define route metadata and generate model controllers with `@decaf-ts/for-http/server`.

```ts
import {
  get,
  post,
  route,
  ServerControllerBuilder,
  ModelControllerFactory,
} from "@decaf-ts/for-http/server";

class HealthController {
  @get("/health")
  health() {
    return { ok: true };
  }
}

// Builder: build the method first, then build the controller class
const builder = new ServerControllerBuilder()
  .withPrefix("/api")
  .withPath("users");
builder
  .addMethod()
  .withMethod("GET")
  .withPath("/ping")
  .withImplementation(() => "ok")
  .build();
const Controller = builder.build();
console.log((Controller as any).__routes__);

// Generated model controller: CRUD, bulk, statement, find*/page, listBy/paginateBy + grouping
const UsersController = ModelControllerFactory.create(User, undefined, {
  idInUrl: true,
  allowStatementlessQuery: true,
  allowGroupingQueries: { count: true, group: false },
  allowBulkStatement: { create: true, read: true, update: false, delete: true },
  auth: { public: false, roles: ["admin"] },
});
```

`get`, `post`, `put`, `patch`, `del`, and `route(method, path)` attach route metadata to methods. `ServerControllerBuilder.build()` creates a class exposing the stored methods plus `__routes__` and `__routeMap__`. `ModelControllerFactory.create(ModelClass, persistence?, config?)` config flags:
- `idInUrl` (default `false`) — POST create carries the pk in the URL; must match `HttpConfig.idInUrl`.
- `allowStatementlessQuery` (default `true`) — adds complex query routes discovered from `@query` / `@route` metadata.
- `allowGroupingQueries` (default `true`) — boolean or per-query flags (`count`, `avg`, `max`, `min`, `sum`, `distinct`, `group`).
- `allowBulkStatement` (default `true`) — boolean or per-operation flags (`create`, `read`, `update`, `delete`).
- `auth` — `{ public?, roles?, namespaces?, skipModelRoles?, skipModelNamespaces? }`.

### Route gates and feature flags

`@decaf-ts/for-http/server` owns the inert, framework-neutral route-gate
vocabulary used by feature flags:

- `RouteGateMetadata` — `{ keys, match: "any" | "all", phase: "bootstrap" | "request", hideAs: 403 | 404, operations?, source }`;
- helpers `appendRouteGate`, `dedupeRouteGates`, `routeGatesFor`,
  `evaluateBootstrapRouteGates`, `evaluateRequestRouteGates`;
- `routeGateExtension` / `applyRouteGateExtension` on the
  `GATE_EXTENSION_KEY` (`"route-gate-extension"`) Decoration extension point.

These carry metadata only — no framework logic and no route-builder change.
`@featureFlag` and `@featureRoute` (from `@decaf-ts/integrations/feature-flags`)
write the gates; `@featureFlag` remains the sole explicit rule carrier. The
Nest and Express adapters attach enforcement and supply the evaluator, and the
feature-flag integration helpers install a default evaluator:

```ts
import "@decaf-ts/for-http/server";
import {
  FeatureFlagModule,
} from "@decaf-ts/integrations/feature-flags/nest";
// or:
import {
  installFeatureFlagExpressRouteGateEvaluator,
} from "@decaf-ts/integrations/feature-flags/express";
```

Missing or uninitialized keys, unavailable evaluators, and throwing evaluations
deny by default (404, or 403 when `hideAs: 403`); bootstrap-phase gates keep
bootstrap semantics. Auth/namespaces remain independent of feature flags: stack
`@auth`/`@uiguard`, `@namespace(...)`, and `@featureFlag(...)`; `@featureAuth`
is a deprecated metadata-only alias (not auth, no combiner).

## SSE event consumption

Description: Consume server-sent model change events with `ServerEventConnector`, or let an adapter bridge its observers with `HttpDispatcher`.

```ts
import { ServerEventConnector } from "@decaf-ts/for-http";
import { AxiosHttpAdapter } from "@decaf-ts/for-http/axios";

const connector = ServerEventConnector.open(
  "https://api.example.com/events",
  () => ({ Authorization: "Bearer <token>" }), // sync or async headers, evaluated per (re)connection
  { reconnectDelayMs: 1000, maxReconnectDelayMs: 30000 } // optional back-off policy
);

const unsubscribe = connector.addListener({
  onEvent([modelName, operation, id, payload]) {
    console.log(modelName, operation, id, payload);
  },
  onError(err) {
    console.error(err);
  },
});

await connector.ensureListening();
console.log(connector.isOpen(), connector.isConnected());

// Adapter-side bridge: adapter.observe(...) syncs subscriptions and forwards SSE events
const adapter = new AxiosHttpAdapter({
  protocol: "https",
  host: "api.example.com",
  eventsListenerPath: "/events",
  eventsSubscription: false,
  eventHeaderResolver: () => ({ Authorization: "Bearer <token>" }),
});
```

`ServerEventConnector.open(url, headers?, options?)` caches one connector per URL; `unsubscribe()`/`removeListener(...)` unregisters a handler and closes the connection when the last listener is removed. `ServerEventConnector.get(url)` returns the cached connector or throws; `ServerEventConnector.close(url)` closes it. `close(force = true)` tears down a connection even while listeners remain.



## FAQ / Known issues

- **Should I use `RestService` or `RestRepository`?** `RestService` is the default (and `adapter.repository()` returns it). Use `RestRepository` when you need repository decoration/handlers or prepared query helpers (`findBy`, `listBy`, `paginateBy`, grouping) before the request. `RestService` disables validation/handlers and raw statements.
- **Why do `Statement().build()` / `parseCondition()` / `Sequence()` throw `UnsupportedError`?** Raw queries and sequences are not natively available on `HttpAdapter`. Use prepared statements (`findBy`, `listBy`, `page`, `paginateBy`, `@query`) or implement the methods in a subclass.
- **`POST /<table>` vs `POST /<table>/<pk...>`?** Creates default to `POST /<table>` with the pk in the body. Set `HttpConfig.idInUrl: true` on the client **and** `idInUrl: true` in `ModelControllerFactoryConfig`/`controllerConfig` on the server so both sides agree. Updates always include the pk in the URL.
- **Why does `allowStatementlessQuery` not remove my routes?** Despite its historical name it is an enabler: default `true` adds complex query routes; set it to `false` to keep only the built-in CRUD/bulk/find/statement routes.
- **Where are request headers read from?** Put them in the `Context` (`headers` slot). If `HttpConfig.headers` is enabled (default) the context `correlationId` is also sent as `x-correlation-id`; set `headers: false` to disable that header.
- **Why does my webhook subscription not match?** Topics are `<model>.<action>` in lowercase (`product.created`). Use `product.*` for all actions of a model, `*.*` for everything, or enable `allowWildcard: true` on the delivery config. A bare model name is treated as `<model>.*`; a mid-pattern `*` matches exactly one segment, a trailing `*` swallows the rest.
- **Why does `WebhookDeliveryService` say "Config not initialized"?** Call `await deliveryService.boot(config, ctx?)` before `start()`/`processBatch()`/`stop()`.
- **Why does signature verification return 401?** The middleware verifies the HMAC-SHA256 of the raw request body (`rawBody` Buffer/string is preferred; fallback is `JSON.stringify(req.body)`) and looks up the subscription by request URL. Header missing/malformed returns 400; unknown subscription or mismatched signature returns 401.
- **`for-nest` webhooks import fails?** Import `DecafWebhookModule` from `@decaf-ts/for-nest/webhooks`; the package root does not re-export it.
- **Custom adapter has no `getClient`?** `Adapter` declares `protected abstract getClient(): CONN`; implement it and `toRequest(...)`/`request(...)` on your `HttpAdapter` subclass. The base handles CRUD/bulk/URL building.
- **Why is `Model.hooks` / `Context.prototype.toResponse` undefined?** `Context.prototype.toResponse` is assigned when `@decaf-ts/for-http/server` is imported and `Model.hooks` is assigned when `@decaf-ts/for-http/hooks` is imported; both run at import time with no separate setup step. Use `context.toResponse(res)`, `Model.hooks(User, allowWildcard)`, `Adapter.transformerFor(adapter)`, and `Adapter.flavoursToTransform()`. Importing `@decaf-ts/for-nest` or `@decaf-ts/for-express` loads `@decaf-ts/for-http/server` and applies the shared statics automatically.

## Coding Principles

- group similar functionality in folders (analog to namespaces but without any namespace declaration)
- one class per file;
- one interface per file (unless interface is just used as a type);
- group types as other interfaces in a types.ts file per folder;
- group constants or enums in a constants.ts file per folder;
- group decorators in a decorators.ts file per folder;
- always import from the specific file, never from a folder or index file (exceptions for dependencies on other packages);
- prefer the usage of established design patters where applicable:
  - Singleton (can be an anti-pattern. use with care);
  - factory;
  - observer;
  - strategy;
  - builder;
  - etc;

## Release Documentation Hooks
Stay aligned with the automated release pipeline by reviewing [Release Notes](./workdocs/reports/RELEASE_NOTES.md) and [Dependencies](./workdocs/reports/DEPENDENCIES.md) after trying these recipes (updated on 2025-11-26).


### Related

[![decaf-ts](https://github-readme-stats.vercel.app/api/pin/?username=decaf-ts&repo=decaf-ts)](https://github.com/decaf-ts/decaf-ts)
[![for-angular](https://github-readme-stats.vercel.app/api/pin/?username=decaf-ts&repo=for-angular)](https://github.com/decaf-ts/for-angular)
[![decorator-validation](https://github-readme-stats.vercel.app/api/pin/?username=decaf-ts&repo=decorator-validation)](https://github.com/decaf-ts/decorator-validation)
[![db-decorators](https://github-readme-stats.vercel.app/api/pin/?username=decaf-ts&repo=db-decorators)](https://github.com/decaf-ts/db-decorators)


### Social

[![LinkedIn](https://img.shields.io/badge/LinkedIn-0077B5?style=for-the-badge&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/decaf-ts/)




#### Languages

![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![NodeJS](https://img.shields.io/badge/Node.js-43853D?style=for-the-badge&logo=node.js&logoColor=white)
![ShellScript](https://img.shields.io/badge/Shell_Script-121011?style=for-the-badge&logo=gnu-bash&logoColor=white)

## Getting help

If you have bug reports, questions or suggestions please [create a new issue](https://github.com/decaf-ts/for-http/issues/new/choose).

## Contributing

I am grateful for any contributions made to this project. Please read [this](./workdocs/tutorials/Contributing.md) to get started.

## Supporting

The first and easiest way you can support it is by [Contributing](./workdocs/tutorials/Contributing.md). Even just finding a typo in the documentation is important.

Financial support is always welcome and helps keep both me and the project alive and healthy.

So if you can, if this project in any way. either by learning something or simply by helping you save precious time, please consider donating.

## License

This project is released under the [Mozilla Public License 2.0](./LICENSE.md).

By developers, for developers...
