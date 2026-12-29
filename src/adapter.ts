import {
  Adapter,
  AdapterFlags,
  Condition,
  Context,
  ContextualArgs,
  FlagsOf,
  MaybeContextualArg,
  Paginator,
  PersistenceKeys,
  prepared,
  PreparedModel,
  PreparedStatement,
  QueryOptions,
  Repository,
  Sequence,
  SequenceOptions,
  Statement,
  UnsupportedError,
  Observer,
} from "@decaf-ts/core";
import {
  BaseError,
  InternalError,
  OperationKeys,
  PrimaryKeyType,
  wrapMethodWithContext,
} from "@decaf-ts/db-decorators";
import {
  HttpConfig,
  HttpFlags,
  HttpMethod,
  HttpRequestOptions,
  HttpResponse,
} from "./types";
import { Model } from "@decaf-ts/decorator-validation";
import {
  apply,
  Constructor,
  Decoration,
  Metadata,
  methodMetadata,
} from "@decaf-ts/decoration";
import { RestService } from "./RestService";
import { HttpErrorsByName, parseErrorMessage, parseHttpError } from "./errors";
import { toKebabCase } from "@decaf-ts/logging";
import { HttpStatement } from "./HttpStatement";
import { HttpPaginator } from "./HttpPaginator";
import { HttpDispatcher } from "./HttpDispatcher";
import { DecafHeaders } from "./constants";
import { ObserverFilter } from "@decaf-ts/core";

/**
 * @description Returns the HTTP method suffix used for adapted repository calls.
 * @summary Returns the HTTP method suffix used for adapted repository calls.
 * @param {any} obj - The obj input.
 * @param {any} before - The before input.
 * @param {any} suffix - The suffix input.
 * @param {any} beforeName - The beforeName input.
 * @returns {any} The resulting value.
 */
export function suffixMethod(
  obj: any,
  before: (...args: any[]) => any,
  suffix: (...args: any[]) => any,
  beforeName?: string
) {
  const name = beforeName ? beforeName : before.name;
  obj[name] = new Proxy(obj[name], {
    apply: async (target, thisArg, argArray) => {
      let results = target.call(thisArg, ...argArray);
      if (results instanceof Promise) results = await results;

      results = suffix.call(thisArg, results);

      if (results instanceof Promise) results = await results;

      return results;
    },
  });
}
/**
 * @description Abstract HTTP adapter for REST API interactions
 * @summary Provides a base implementation for HTTP adapters with methods for CRUD operations,
 * URL construction, and error handling. This class extends the core Adapter class and
 * implements the necessary methods for HTTP communication. Concrete implementations
 * must provide specific HTTP client functionality.
 * @template Y - The native HTTP client type
 * @template Q - The query type used by the adapter
 * @template F - The HTTP flags type, extending HttpFlags
 * @template C - The context type, extending Context<F>
 * @param {Y} native - The native HTTP client instance
 * @param {HttpConfig} config - Configuration for the HTTP adapter
 * @param {string} flavour - The adapter flavor identifier
 * @param {string} [alias] - Optional alias for the adapter
 * @class HttpAdapter
 * @example
 * ```typescript
 * // Example implementation with Axios
 * class AxiosAdapter extends HttpAdapter<AxiosInstance, AxiosRequestConfig> {
 *   constructor(config: HttpConfig) {
 *     super(axios.create(), config, 'axios');
 *   }
 *
 *   async request<V>(details: AxiosRequestConfig): Promise<V> {
 *     const response = await this.native.request(details);
 *     return response.data;
 *   }
 *
 *   // Implement other abstract methods...
 * }
 * ```
 */
export abstract class HttpAdapter<
  CONF extends HttpConfig,
  CON,
  REQ,
  Q extends PreparedStatement<any> = PreparedStatement<any>,
  C extends Context<HttpFlags> = Context<HttpFlags>,
> extends Adapter<CONF, CON, Q, C> {
  protected constructor(config: CONF, flavour: string, alias?: string) {
    super(
      Object.assign({}, config, {
        headers: typeof config.headers === "undefined" ? true : config.headers,
        events: typeof config.events === "undefined" ? true : config.events,
      }),
      flavour,
      alias
    );

    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    [
      this.create,
      this.read,
      this.update,
      this.delete,
      this.createAll,
      this.readAll,
      this.updateAll,
      this.deleteAll,
    ].forEach((method) => {
      suffixMethod(
        this,
        method,
        (res: any) =>
          self.parseResponse.call(self, undefined, method.name, res),
        method.name
      );
    });
    wrapMethodWithContext(
      this,
      (...args: any[]) => args,
      this.request,
      (res: any, ctx: C) => {
        const parsers = self.config.parsers;
        if (!parsers) return res;
        parsers.forEach((p) => p(res, ctx));
        return res;
      },
      this.request.name
    );
  }

  /**
   * @description Generates operation flags with HTTP headers
   * @summary Extends the base flags method to ensure HTTP headers exist on the flags payload.
   * @template M - The model type
   * @param {OperationKeys|string} operation - The type of operation being performed
   * @param {Constructor | Constructor[]} model - The target model constructor(s)
   * @param {Partial<FlagsOf<C>>} overrides - Optional flag overrides
   * @param {...any[]} args - Additional arguments forwarded to the base implementation
   * @return {Promise<FlagsOf<C>>} The flags object with headers
   */
  protected override async flags<M extends Model>(
    operation: OperationKeys | string,
    model: Constructor<M> | Constructor<M>[],
    overrides: Partial<FlagsOf<C>>
  ): Promise<FlagsOf<C>> {
    return super.flags(
      operation,
      model,
      Object.assign(
        {
          headers: overrides.headers ?? {},
        },
        overrides
      )
    );
  }

  protected override Dispatch(): any {
    return new HttpDispatcher();
  }

  override observe(observer: Observer, filter?: ObserverFilter): () => void {
    const unregister = super.observe(observer, filter);
    if (this.dispatch)
      (this.dispatch as HttpDispatcher)
        .syncSubscriptions()
        .catch((e) => console.warn(`Failed to sync event subscriptions: ${e}`));
    return unregister;
  }

  override unObserve(observer: Observer): void {
    super.unObserve(observer);
    if (this.dispatch)
      (this.dispatch as HttpDispatcher)
        .syncSubscriptions()
        .catch((e) => console.warn(`Failed to sync event subscriptions: ${e}`));
  }

  /**
   * @description Resolves the headers for the SSE stream and subscription calls
   * @summary Invokes `config.eventHeaderResolver` (bound to the config, so resolvers
   * written as methods keep working) and keeps only string-valued headers.
   * @return {Promise<Record<string, string>>} The headers to send
   */
  protected async getEventHeaders(): Promise<Record<string, string>> {
    const resolver = this.config.eventHeaderResolver;
    if (typeof resolver !== "function") return {};

    const headers = await Promise.resolve(resolver.call(this.config));
    return Object.fromEntries(
      Object.entries(headers || {}).filter(
        ([, value]) => typeof value === "string"
      )
    ) as Record<string, string>;
  }

  /**
   * @description Returns the repository constructor for this adapter
   * @summary Provides the RestService class as the repository implementation for this HTTP adapter.
   * This method is used to create repository instances that work with this adapter type.
   * @template R - Repository subtype working with this adapter
   * @return {Constructor<R>} The repository constructor
   */
  override repository<
    R extends Repository<any, Adapter<CONF, CON, Q, C>>,
  >(): Constructor<R> {
    return RestService as unknown as Constructor<R>;
  }

  /**
   * @description Prepares a model for persistence
   * @summary Converts a model instance into a format suitable for database storage,
   * handling column mapping and separating transient properties
   * @template M - The model type
   * @param {M} model - The model instance to prepare
   * @param pk - The primary key property name
   * @param args
   * @return The prepared data
   */
  override prepare<M extends Model>(
    model: M,
    ...args: ContextualArgs<C>
  ): PreparedModel {
    const { log } = this.logCtx(args, this.prepare);
    const result = Object.assign({}, model);
    if ((model as any)[PersistenceKeys.METADATA]) {
      log.silly(
        `Passing along persistence metadata for ${(model as any)[PersistenceKeys.METADATA]}`
      );
      Object.defineProperty(result, PersistenceKeys.METADATA, {
        enumerable: false,
        writable: false,
        configurable: true,
        value: (model as any)[PersistenceKeys.METADATA],
      });
    }

    return {
      record: model,
      id: model[Model.pk(model.constructor as Constructor<M>)] as string,
    };
  }

  /**
   * @description Converts database data back into a model instance
   * @summary Reconstructs a model instance from database data, handling column mapping
   * and reattaching transient properties
   * @template M - The model type
   * @param obj - The database record
   * @param {string|Constructor<M>} clazz - The model class or name
   * @param pk - The primary key property name
   * @param {string|number|bigint} id - The primary key value
   * @return {M} The reconstructed model instance
   */
  override revert<M extends Model>(
    obj: Record<string, any>,
    clazz: string | Constructor<M>,
    id: PrimaryKeyType,
    ...args: ContextualArgs<C>
  ): M {
    const { log } = this.logCtx(args, this.revert);
    const ob: Record<string, any> = {};
    const m = (
      typeof clazz === "string" ? Model.build(ob, clazz) : new clazz(ob)
    ) as M;
    log.silly(`Rebuilding model ${m.constructor.name} id ${id}`);
    const constr = typeof clazz === "string" ? Model.get(clazz) : clazz;
    if (!constr)
      throw new InternalError(
        `Failed to retrieve model constructor for ${clazz}`
      );
    const result = new (constr as Constructor<M>)(obj);
    const metadata = obj[PersistenceKeys.METADATA];
    if (metadata) {
      log.silly(
        `Passing along ${this.flavour} persistence metadata for ${m.constructor.name} id ${id}: ${metadata}`
      );
      Object.defineProperty(result, PersistenceKeys.METADATA, {
        enumerable: false,
        configurable: false,
        writable: false,
        value: metadata,
      });
    }

    return result;
  }

  protected toTableName<M extends Model>(t: string | Constructor<M>) {
    return typeof t === "string" ? t : toKebabCase(Model.tableName(t));
  }

  protected toHeaders(ctx: C) {
    const fromCtx: Record<string, any> = {};
    if (this.config.headers) {
      const correlationId = ctx.getOrUndefined("correlationId");
      if (correlationId) fromCtx[DecafHeaders.CORRELATION_ID] = correlationId;
    }
    return { ...fromCtx, ...(ctx.getOrUndefined("headers") || {}) };
  }

  /**
   * @description Constructs a URL for API requests
   * @summary Builds a complete URL for API requests using the configured protocol and host,
   * the specified table name, and optional query parameters. The method handles URL encoding.
   * @param {string | Constructor} tableName - The name of the table or endpoint
   * @return {string} The encoded URL string
   */
  url<M extends Model>(tableName: string | Constructor<M>): string;
  /**
   * @description Constructs a URL for API requests
   * @summary Builds a complete URL for API requests using the configured protocol and host,
   * the specified table name, and optional query parameters. The method handles URL encoding.
   * @param {string | Constructor} tableName - The name of the table or endpoint
   * @param {string[]} pathParams - Optional query parameters
   * @return {string} The encoded URL string
   */
  url<M extends Model>(
    tableName: string | Constructor<M>,
    pathParams: string[]
  ): string;
  /**
   * @description Constructs a URL for API requests
   * @summary Builds a complete URL for API requests using the configured protocol and host,
   * the specified table name, and optional query parameters. The method handles URL encoding.
   * @param {string | Constructor} tableName - The name of the table or endpoint
   * @param {Record<string, string | number>} queryParams - Optional query parameters
   * @return {string} The encoded URL string
   */
  url<M extends Model>(
    tableName: string | Constructor<M>,
    queryParams: Record<string, string | number>
  ): string;
  url<M extends Model>(
    tableName: string | Constructor<M>,
    pathParams: string[],
    queryParams: Record<string, string | number>
  ): string;
  /**
   * @description Constructs a URL for API requests
   * @summary Builds a complete URL for API requests using the configured protocol and host,
   * the specified table name, and optional query parameters. The method handles URL encoding.
   * @param {string | Constructor} tableName - The name of the table or endpoint
   * @param {string[]} [pathParams] - Optional query parameters
   * @param {Record<string, string | number>} [queryParams] - Optional query parameters
   * @return {string} The encoded URL string
   */
  url<M extends Model>(
    tableName: string | Constructor<M>,
    pathParams?: string[] | Record<string, string | number>,
    queryParams?: Record<string, string | number>
  ): string {
    if (!queryParams) {
      if (pathParams && !Array.isArray(pathParams)) {
        queryParams = pathParams;
        pathParams = [];
      }
    }

    tableName = this.toTableName(tableName);
    const url = new URL(
      `${this.config.protocol}://${this.config.host}/${tableName}${pathParams && pathParams.length ? `/${(pathParams as string[]).join("/")}` : ""}`
    );
    if (queryParams)
      Object.entries(queryParams).forEach(([key, value]) => {
        if (Array.isArray(value)) {
          value.forEach((v) => url.searchParams.append(key, v.toString()));
        } else if (typeof value === "object") {
          url.searchParams.append(key, JSON.stringify(value));
        } else if (typeof value !== "undefined") {
          url.searchParams.append(key, value.toString());
        }
      });

    return url.toString();
  }

  abstract toRequest(query: Q): REQ;
  abstract toRequest(ctx: C): REQ;
  abstract toRequest(query: Q, ctx: C): REQ;
  abstract toRequest(
    method: HttpMethod,
    url: string,
    data?: unknown,
    options?: HttpRequestOptions
  ): REQ;
  abstract toRequest(
    ctxOrQueryOrMethod: C | Q | HttpMethod,
    ctxOrUrl?: C | string,
    data?: unknown,
    options?: HttpRequestOptions
  ): REQ;

  protected toHttpResponse<V = any, E = unknown>(
    parsed: any,
    raw?: any
  ): HttpResponse<V, E> {
    if (
      parsed &&
      typeof parsed === "object" &&
      ("code" in parsed || "error" in parsed)
    ) {
      return parsed as HttpResponse<V, E>;
    }

    const candidate = typeof raw !== "undefined" ? raw : parsed;
    const code =
      candidate && typeof candidate.code === "number"
        ? candidate.code
        : candidate && typeof candidate.status === "number"
          ? candidate.status
          : undefined;
    const error =
      parsed && typeof parsed === "object" && "error" in parsed
        ? (parsed.error as E)
        : candidate && typeof candidate === "object" && "error" in candidate
          ? (candidate.error as E)
          : undefined;

    return {
      code,
      data: parsed as V,
      error,
    };
  }

  async get<V = any, E = unknown>(
    url: string,
    options?: HttpRequestOptions,
    ...args: MaybeContextualArg<C>
  ): Promise<HttpResponse<V, E>> {
    const { ctx } = (await this.logCtx(args, this.get.name, true)).for(
      this.get
    );
    try {
      const res = await this.request<any>(
        this.toRequest("GET", url, undefined, options),
        ctx
      );
      const parsed = this.parseResponse(undefined, "GET", res) as V;
      return this.toHttpResponse<V, E>(parsed, res);
    } catch (e: any) {
      throw this.parseError(e);
    }
  }

  async post<V = any, E = unknown>(
    url: string,
    data: unknown,
    options?: HttpRequestOptions,
    ...args: MaybeContextualArg<C>
  ): Promise<HttpResponse<V, E>> {
    const { ctx } = (await this.logCtx(args, this.post.name, true)).for(
      this.post
    );
    try {
      const res = await this.request<any>(
        this.toRequest("POST", url, data, options),
        ctx
      );
      const parsed = this.parseResponse(undefined, "POST", res) as V;
      return this.toHttpResponse<V, E>(parsed, res);
    } catch (e: any) {
      throw this.parseError(e);
    }
  }

  async put<V = any, E = unknown>(
    url: string,
    data: unknown,
    options?: HttpRequestOptions,
    ...args: MaybeContextualArg<C>
  ): Promise<HttpResponse<V, E>> {
    const { ctx } = (await this.logCtx(args, this.put.name, true)).for(
      this.put
    );
    try {
      const res = await this.request<any>(
        this.toRequest("PUT", url, data, options),
        ctx
      );
      const parsed = this.parseResponse(undefined, "PUT", res) as V;
      return this.toHttpResponse<V, E>(parsed, res);
    } catch (e: any) {
      throw this.parseError(e);
    }
  }

  /**
   * @description Sends an HTTP request
   * @summary Abstract method that must be implemented by subclasses to send HTTP requests
   * using the native HTTP client. This is the core method for making API calls.
   * @template V - The response value type
   * @param {REQ} details - The request details specific to the HTTP client
   * @return {Promise<V>} A promise that resolves with the response data
   */
  abstract request<V>(details: REQ, ...args: MaybeContextualArg<C>): Promise<V>;

  protected extractIdArgs<M extends Model>(
    model: Constructor<M> | string,
    id: PrimaryKeyType
  ): string[] {
    const idStr = id.toString();
    if (typeof model === "string") return [idStr];
    const composed = Model.composed(model, Model.pk(model));
    if (!composed) return [idStr];
    return idStr.split(composed.separator);
  }

  /**
   * @description Builds the URL of a create
   * @summary REST default: the collection (`POST /<table>`), the pk travels in the body.
   * With the `idInUrl` config option the pk (and composed pk parts) is appended
   * (`POST /<table>/<pk...>`); the decaf server must be configured with the same option.
   * @template M - The model type
   * @param {Constructor<M> | string} tableName - The model constructor or table name
   * @param {PrimaryKeyType} id - The resource id (may be a composed pk)
   * @return {string} The encoded URL string
   */
  protected createUrl<M extends Model>(
    tableName: Constructor<M> | string,
    id: PrimaryKeyType
  ): string {
    return (this.config as HttpConfig).idInUrl === true
      ? this.pkUrl(tableName, id)
      : this.url(tableName);
  }

  /**
   * @description Builds the URL of a single resource (`/<table>/<pk...>`)
   * @summary Used by updates (always, as REST prescribes) and by creates with `idInUrl`.
   * Composed pks are split into their parts.
   * @template M - The model type
   * @param {Constructor<M> | string} tableName - The model constructor or table name
   * @param {PrimaryKeyType} id - The resource id (may be a composed pk)
   * @return {string} The encoded URL string
   */
  protected pkUrl<M extends Model>(
    tableName: Constructor<M> | string,
    id: PrimaryKeyType
  ): string {
    return this.url(
      tableName,
      this.extractIdArgs(tableName as Constructor<M>, id)
    );
  }

  parseResponse<M extends Model>(
    clazz: Constructor<M> | undefined,
    method: OperationKeys | string,
    res: any
  ): any {
    if (clazz && Paginator.isSerializedPage(res))
      return Object.assign({}, res, {
        data: res.data.map((d: any) => new clazz(d)),
      });

    return res;
  }

  /**
   * @description Creates a new resource
   * @summary Abstract method that must be implemented by subclasses to create a new resource
   * via HTTP. This typically corresponds to a POST request.
   * @param {string} tableName - The name of the table or endpoint
   * @param {string|number} id - The identifier for the resource
   * @param {Record<string, any>} model - The data model to create
   * @param {...any[]} args - Additional arguments
   * @return {Promise<Record<string, any>>} A promise that resolves with the created resource
   */
  override async create<M extends Model>(
    tableName: Constructor<M>,
    id: PrimaryKeyType,
    model: Record<string, any>,
    ...args: ContextualArgs<C>
  ): Promise<Record<string, any>> {
    const url = this.createUrl(tableName, id);
    const response = await this.post<Record<string, any>>(
      url,
      JSON.stringify(model),
      { headers: { "Content-Type": "application/json" } },
      ...args
    );
    return response.data as Record<string, any>;
  }

  override async createAll<M extends Model>(
    tableName: Constructor<M>,

    ids: PrimaryKeyType[],
    model: Record<string, any>[],
    ...args: ContextualArgs<C>
  ): Promise<Record<string, any>[]> {
    const url = this.url(tableName, ["bulk"]);
    const response = await this.post<Record<string, any>[]>(
      url,
      JSON.stringify(model),
      { headers: { "Content-Type": "application/json" } },
      ...args
    );
    return response.data as Record<string, any>[];
  }

  /**
   * @description Retrieves a resource by ID
   * @summary Abstract method that must be implemented by subclasses to retrieve a resource
   * via HTTP. This typically corresponds to a GET request.
   * @param {string} tableName - The name of the table or endpoint
   * @param {string|number|bigint} id - The identifier for the resource
   * @param {...any[]} args - Additional arguments
   * @return {Promise<Record<string, any>>} A promise that resolves with the retrieved resource
   */
  override async read<M extends Model>(
    tableName: Constructor<M>,
    id: PrimaryKeyType,
    ...args: ContextualArgs<C>
  ): Promise<Record<string, any>> {
    const url = this.url(tableName, this.extractIdArgs(tableName, id));
    const response = await this.get<Record<string, any>>(
      url,
      undefined,
      ...args
    );
    return response.data as Record<string, any>;
  }

  override async readAll<M extends Model>(
    tableName: Constructor<M>,
    ids: PrimaryKeyType[],
    ...args: ContextualArgs<C>
  ): Promise<Record<string, any>[]> {
    const url = this.url(tableName, ["bulk"], { ids } as any);
    const response = await this.get<Record<string, any>[]>(
      url,
      undefined,
      ...args
    );
    return response.data as Record<string, any>[];
  }

  /**
   * @description Updates an existing resource
   * @summary Abstract method that must be implemented by subclasses to update a resource
   * via HTTP. This typically corresponds to a PUT or PATCH request.
   * @param {string} tableName - The name of the table or endpoint
   * @param {string|number} id - The identifier for the resource
   * @param {Record<string, any>} model - The updated data model
   * @param {...any[]} args - Additional arguments
   * @return {Promise<Record<string, any>>} A promise that resolves with the updated resource
   */
  override async update<M extends Model>(
    tableName: Constructor<M>,
    id: string | number,
    model: Record<string, any>,
    ...args: ContextualArgs<C>
  ): Promise<Record<string, any>> {
    const url = this.pkUrl(tableName, id);
    const response = await this.put<Record<string, any>>(
      url,
      JSON.stringify(model),
      { headers: { "Content-Type": "application/json" } },
      ...args
    );
    return response.data as Record<string, any>;
  }

  override async updateAll<M extends Model>(
    tableName: Constructor<M>,

    ids: PrimaryKeyType[],
    model: Record<string, any>[],
    ...args: ContextualArgs<C>
  ): Promise<Record<string, any>[]> {
    const url = this.url(tableName, ["bulk"]);
    const response = await this.put<Record<string, any>[]>(
      url,
      JSON.stringify(model),
      { headers: { "Content-Type": "application/json" } },
      ...args
    );
    return response.data as Record<string, any>[];
  }

  /**
   * @description Deletes a resource by ID
   * @summary Abstract method that must be implemented by subclasses to delete a resource
   * via HTTP. This typically corresponds to a DELETE request.
   * @param {string} tableName - The name of the table or endpoint
   * @param {string|number|bigint} id - The identifier for the resource to delete
   * @param {...any[]} args - Additional arguments
   * @return {Promise<Record<string, any>>} A promise that resolves with the deletion result
   */
  override async delete<M extends Model>(
    tableName: Constructor<M>,
    id: PrimaryKeyType,
    ...args: ContextualArgs<C>
  ): Promise<Record<string, any>>;
  override async delete<V = any>(
    url: string,
    options?: HttpRequestOptions,
    ...args: MaybeContextualArg<C>
  ): Promise<HttpResponse<V>>;
  override async delete<M extends Model, V = any>(
    tableNameOrUrl: Constructor<M> | string,
    idOrOptions?: PrimaryKeyType | HttpRequestOptions,
    ...args: MaybeContextualArg<C>
  ): Promise<Record<string, any> | HttpResponse<V>> {
    const { ctx } = (await this.logCtx(args, this.delete.name, true)).for(
      this.delete
    );
    if (
      typeof idOrOptions === "undefined" ||
      (typeof idOrOptions === "object" && !Array.isArray(idOrOptions))
    ) {
      if (typeof tableNameOrUrl !== "string") {
        throw new InternalError(
          "Simple delete(url, options) requires a URL string"
        );
      }
      try {
        const response = await this.request<any>(
          this.toRequest(
            "DELETE",
            tableNameOrUrl,
            undefined,
            idOrOptions as HttpRequestOptions | undefined
          ),
          ctx
        );
        const parsed = this.parseResponse(undefined, "DELETE", response) as V;
        return this.toHttpResponse<V>(parsed, response);
      } catch (e: any) {
        throw this.parseError(e);
      }
    }

    const id = idOrOptions as PrimaryKeyType;
    const url = this.url(
      tableNameOrUrl as Constructor<M>,
      this.extractIdArgs(tableNameOrUrl as Constructor<M>, id)
    );
    const response = await this.delete<Record<string, any>>(
      url,
      undefined,
      ctx
    );
    return response.data as Record<string, any>;
  }

  override async deleteAll<M extends Model>(
    tableName: Constructor<M>,
    ids: PrimaryKeyType[],
    ...args: ContextualArgs<C>
  ): Promise<Record<string, any>[]> {
    const url = this.url(tableName, ["bulk"], { ids } as any);
    const response = (await this.delete<Record<string, any>[]>(
      url,
      undefined,
      ...args
    )) as HttpResponse<Record<string, any>[]>;
    return response.data as Record<string, any>[];
  }

  /**
   * @description Executes a raw query
   * @summary Method for executing raw queries directly with the HTTP client.
   * This method is not supported by default in HTTP adapters and throws an UnsupportedError.
   * Subclasses can override this method to provide implementation.
   * @template R - The result type
   * @param {Q} rawInput - The raw query input
   * @param {boolean} process - Whether to process the result
   * @param {...any[]} args - Additional arguments
   * @return {Promise<R>} A promise that resolves with the query result
   * @throws {UnsupportedError} Always throws as this method is not supported by default
   */
  raw<R>(rawInput: Q, ...args: ContextualArgs<C>): Promise<R> {
    const { ctxArgs, ctx } = this.logCtx(args, this.raw);
    const req = this.toRequest(rawInput, ctx);
    return this.request(req, ...ctxArgs);
  }

  /**
   * @description Creates a sequence
   * @summary Method for creating a sequence for generating unique identifiers.
   * This method is not supported by default in HTTP adapters and throws an UnsupportedError.
   * Subclasses can override this method to provide implementation.
   * @param {SequenceOptions} options - Options for creating the sequence
   * @return {Promise<Sequence>} A promise that resolves with the created sequence
   * @throws {UnsupportedError} Always throws as this method is not supported by default
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  override Sequence(options: SequenceOptions): Promise<Sequence> {
    return Promise.reject(
      new UnsupportedError(
        "Api is not natively available for HttpAdapters. If required, please extends this class"
      )
    );
  }

  /**
   * @description Creates a statement for querying
   * @summary Method for creating a statement for building and executing queries.
   * This method is not supported by default in HTTP adapters and throws an UnsupportedError.
   * Subclasses can override this method to provide implementation.
   * @template M - The model type
   * @template ! - The raw query type
   * @return {Statement<Q, M, any>} A statement object for building queries
   * @throws {UnsupportedError} Always throws as this method is not supported by default
   */
  override Statement<M extends Model>(
    overrides?: Partial<AdapterFlags>
  ): Statement<M, Adapter<CONF, CON, Q, C>, any> {
    return new HttpStatement(this, overrides);
  }

  override Paginator<M extends Model>(
    query: Q,
    size: number,
    clazz: Constructor<M>
  ): Paginator<M, M, Q> {
    return new HttpPaginator<M, Q, HttpAdapter<CONF, CON, REQ, Q, C>>(
      this,
      query,
      size,
      clazz
    ) as any;
  }

  /**
   * @description Parses a condition into a query
   * @summary Method for parsing a condition object into a query format understood by the HTTP client.
   * This method is not supported by default in HTTP adapters and throws an UnsupportedError.
   * Subclasses can override this method to provide implementation.
   * @param {Condition<any>} condition - The condition to parse
   * @return {Q} The parsed query
   * @throws {UnsupportedError} Always throws as this method is not supported by default
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  parseCondition(condition: Condition<any>): Q {
    throw new UnsupportedError(
      "Api is not natively available for HttpAdapters. If required, please extends this class"
    );
  }

  /**
   * @description Converts any failure of an HTTP call into the matching decaf error
   * @summary Accepts a decaf error (returned as is), an HTTP-client error carrying a
   * `response` (`{ status, data }`), a bare HTTP status, or a message. Structured
   * information — the error named by the server in the body/message
   * (`[Name][code] message`), then the HTTP status — is resolved by
   * {@link parseHttpError}; unstructured messages fall back to name matching.
   * @param {Error | string | number} err - The failure to convert
   * @return {BaseError} The decaf error
   */
  static parseError<E extends BaseError>(
    err: Error | string | number,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    ...args: any[]
  ): E {
    if (err instanceof BaseError) return err as E;
    const response = (err as any)?.response;
    if (response && typeof response.status === "number")
      return parseHttpError(
        response.status,
        typeof response.data !== "undefined" ? response.data : response.body
      ) as E;
    if (typeof err === "number") return parseHttpError(err) as E;

    const msg =
      typeof err === "string" ? err : err?.message || String(err ?? "");
    const parsed = parseErrorMessage(msg);
    if (parsed.name && HttpErrorsByName[parsed.name])
      return parseHttpError(parsed.code, msg) as E;
    const bareStatus =
      msg.match(/^\s*([1-5]\d\d)\s*$/) ||
      msg.match(/status code ([1-5]\d\d)\b/i);
    if (bareStatus) return parseHttpError(Number(bareStatus[1]), msg) as E;
    const named = Object.keys(HttpErrorsByName).find((name) =>
      msg.includes(name)
    );
    if (named) return HttpErrorsByName[named](msg) as E;
    return new InternalError(err as Error | string) as E;
  }

  static override decoration() {
    super.decoration();
    function query(options: QueryOptions) {
      return function query(obj: object, prop?: any, descriptor?: any) {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        function innerQuery(options: QueryOptions) {
          return function innerQuery(
            obj: any,
            propertyKey?: any,
            descriptor?: any
          ) {
            (descriptor as TypedPropertyDescriptor<any>).value = new Proxy(
              (descriptor as TypedPropertyDescriptor<any>).value,
              {
                async apply(
                  target: any,
                  thisArg: any,
                  args: any[]
                ): Promise<any> {
                  const repo = thisArg as Repository<any, any>;
                  const { log, ctxArgs } = (
                    await repo["logCtx"](args, OperationKeys.READ, true)
                  ).for(prop);
                  log.verbose(`Running prepared statement ${target.name}`);
                  log.debug(`With args: ${JSON.stringify(args, null, 2)}`);
                  return (thisArg as Repository<any, any>).statement(
                    target.name,
                    ...ctxArgs
                  );
                },
              }
            );
          };
        }

        return apply(
          methodMetadata(Metadata.key(PersistenceKeys.QUERY, prop), options),
          prepared(),
          innerQuery(options)
        )(obj, prop, descriptor);
      };
    }

    Decoration.for(PersistenceKeys.QUERY)
      .define({
        decorator: query,
      } as any)
      .apply();
  }
}

HttpAdapter.decoration();
