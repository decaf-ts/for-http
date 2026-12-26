# decaf-ts/for-http — Detailed Description

This package provides the HTTP integration layer for decaf-ts on both the client and server side.

## Package exports

| Subpath | Purpose |
|---|---|
| `@decaf-ts/for-http` | Core adapter, REST service/repository, prepared statements and pagination, HTTP errors, SSE event connector, and re-exports of the Axios adapter. |
| `@decaf-ts/for-http/axios` | `AxiosHttpAdapter`, `AxiosFlavour`, `AxiosFlags`, and `TaskResponseParser`. |
| `@decaf-ts/for-http/server` | Server primitives: route decorators, controller builders/factories, `AuthHandler`, request-to-context transformers, logging and gates, `installForHttp()`/`uninstallForHttp()`, registration helpers, and free introspection functions. |
| `@decaf-ts/for-http/hooks` | Webhook engine: models, `@hook`, publisher/subscription/delivery/worker services, signature middleware; `@hook` installs the server extension pack through `installForHttp()`. |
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
- **Transformers and server extensions**: `RequestToContextTransformer` and `requestToContextTransformer(flavour)` register a transformer per adapter flavour. `RamTransformer` maps context `user` to `{ UUID: user, overrides: {} }` and is registered for `ram` by `registerRamTransformer()` (called from `installForHttp()`). The `@decaf-ts/for-http/server` entrypoint is side-effect free on import and is the single owner of `installForHttp()`/`uninstallForHttp()`, the explicit registration helpers (`registerHttpLogParams`, `registerRamTransformer`, `registerRequestToContextTransformer`), and the free introspection functions (`modelHooks`, `transformerFor`, `flavoursToTransform`, `toResponse`, `contextToResponse`). `installForHttp()` exposes `Adapter.transformerFor`, `Adapter.flavoursToTransform`, `Context.prototype.toResponse`, and `Model.hooks` through the extension registry and registers the package version; `@decaf-ts/for-nest` and `@decaf-ts/for-express` call it from their own install facades without duplicate patching.
- **Webhooks**: `@hook` marks models for event publishing. Three persistence models (`WebhookSubscription`, `WebhookEventRecord`, `WebhookDelivery`) back `WebhookSubscriptionService`, `WebhookPublisherService`, `WebhookDeliveryService` (polling or synchronous delivery), and `WebhookSignatureMiddleware`. Payloads are signed with HMAC-SHA256 and retried with exponential backoff (30s, 1m, 2m, ... capped at 30m; default 12 attempts). `WebhookDeliveryService.initialize()` registers the three webhook models with the adapter's alias (or `HookKey`) via `uses(...)` and calls `adapter.registerModel(model)` before `client.initialize(ctx)`, so adapters with model-registration index lifecycles include the webhook indexes during initialization; the optional post-initialize callback remains supported. The models declare corrected composite indexes (`eventId`/`topic`/`active` start their own field followed by `["createdAt", "id"]`; `status` composes with `["nextAttemptAt"]` for due-delivery queries) plus `id` self-indexes on `WebhookDelivery` and `WebhookEventRecord` for fallback id queries. The CouchDB index planner's strict-equality rules then select self-indexes where the composite is not valid for the actual query (e.g. due-delivery `status $in` selects `nextAttemptAt`, and an event-topic sort on `createdAt` alone selects `createdAt`; trailing `id` selects `[topic, createdAt, id]`).
- **Errors**: HTTP-specific errors (`MethodNotAllowedError`, `NotAcceptableError`, `RequestTimeoutError`, `PayloadTooLargeError`, `UnsupportedMediaTypeError`, `TooManyRequestsError`, `BadGatewayError`, `GatewayTimeoutError`) plus `parseHttpError` satisfy the shared contract with the decaf server integrations.

## Flow overview

1. Instantiate a concrete adapter (normally `AxiosHttpAdapter`) with an `HttpConfig`.
2. Resolve a repository/service for a model (`RestService` by default, or `RestRepository`/`Repository.forModel`).
3. Call CRUD or bulk methods, or raw helpers; pass a `Context` last to carry headers, correlation id, flags, and logging state.
4. On the server side, call `installForHttp()` at bootstrap if you need server extensions before any decorator/entrypoint runs, generate controllers with `ModelControllerFactory` (or build them manually), authorize with an `AuthHandler`, and optionally expose SSE events and webhook delivery.
