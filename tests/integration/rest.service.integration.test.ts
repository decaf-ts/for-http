import { RestService } from "../../src/RestService";
import { HttpAdapter } from "../../src/adapter";
import type { HttpConfig, HttpMethod, HttpRequestOptions } from "../../src/types";
import {
  InternalError,
  BaseError,
  PrimaryKeyType,
  id,
} from "@decaf-ts/db-decorators";
import { Model, ModelArg, model } from "@decaf-ts/decorator-validation";
import { Constructor, prop } from "@decaf-ts/decoration";
import {
  ContextualArgs,
  Context,
  installCore,
  uninstallCore,
} from "@decaf-ts/core";

class TestHttpAdapter extends HttpAdapter<HttpConfig, any, any, any> {
  private readonly observerEntries: { observer: any; filter?: any }[] = [];

  constructor(config: HttpConfig, alias?: string) {
    super(config, "test-http", alias);
  }
  protected override getClient() {
    return {} as any;
  }
  override async request<V>(details: any): Promise<V> {
    if (
      details &&
      typeof details === "object" &&
      typeof details.url === "string" &&
      typeof details.method === "string"
    ) {
      const url = new URL(details.url);
      if (url.pathname.endsWith("/bulk")) {
        if (details.method === "GET" || details.method === "DELETE") {
          return url.searchParams
            .getAll("ids")
            .map((id) => ({ id })) as unknown as V;
        }
        if (details.method === "POST" || details.method === "PUT") {
          if (Array.isArray(details.data)) return details.data as V;
          if (typeof details.data === "string")
            return JSON.parse(details.data) as V;
        }
      }
    }
    return details as V;
  }

  toRequest(
    ctxOrQueryOrMethod: any,
    ctxOrUrl?: any,
    data?: unknown,
    options?: HttpRequestOptions
  ): any {
    if (typeof ctxOrQueryOrMethod === "string") {
      return {
        method: ctxOrQueryOrMethod as HttpMethod,
        url: ctxOrUrl,
        data,
        ...(options || {}),
      };
    }
    return {};
  }

  async create<M extends Model>(
    tableName: Constructor<M>,
    id: PrimaryKeyType,
    model: Record<string, any>,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    ...args: ContextualArgs<Context>
  ): Promise<Record<string, any>> {
    return { ...model, created: true };
  }
  async read<M extends Model>(
    tableName: Constructor<M>,
    id: PrimaryKeyType,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    ...args: ContextualArgs<Context>
  ): Promise<Record<string, any>> {
    return { id, tableName } as any;
  }
  async update<M extends Model>(
    tableName: Constructor<M>,
    id: PrimaryKeyType,
    model: Record<string, any>,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    ...args: ContextualArgs<Context>
  ): Promise<Record<string, any>> {
    return { ...model, updated: true };
  }
  async delete<M extends Model>(
    tableName: Constructor<M>,
    id: PrimaryKeyType,
    ...args: ContextualArgs<Context>
  ): Promise<Record<string, any>>;
  async delete(url: string, options?: HttpRequestOptions): Promise<any>;
  async delete<M extends Model>(
    tableNameOrUrl: Constructor<M> | string,
    idOrOptions?: PrimaryKeyType | HttpRequestOptions,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    ...args: ContextualArgs<Context>
  ): Promise<Record<string, any>> {
    if (
      typeof idOrOptions === "undefined" ||
      (typeof idOrOptions === "object" && !Array.isArray(idOrOptions))
    ) {
      if (
        typeof tableNameOrUrl === "string" &&
        tableNameOrUrl.includes("/bulk")
      ) {
        const url = new URL(tableNameOrUrl);
        return {
          code: 200,
          data: url.searchParams.getAll("ids").map((id) => ({ id })),
        } as unknown as Record<string, any>;
      }
      return {
        code: 200,
        data: { method: "DELETE", url: tableNameOrUrl, ...(idOrOptions || {}) },
      };
    }
    return { id: idOrOptions, deleted: true } as any;
  }

  parseError<E extends BaseError>(err: Error): E {
    throw err;
  }

  override observe(observer: any, filter?: any): void {
    if (this.observerEntries.some((entry) => entry.observer === observer))
      return;
    this.observerEntries.push({ observer, filter });
  }

  override unObserve(observer: any): void {
    const index = this.observerEntries.findIndex(
      (entry) => entry.observer === observer
    );
    if (index === -1) throw new InternalError("Observer not registered");
    this.observerEntries.splice(index, 1);
  }

  override async updateObservers<M extends Model>(
    tableName: Constructor<M>,
    operation: string,
    id: PrimaryKeyType,
    ...args: ContextualArgs<Context>
  ): Promise<void> {
    await Promise.all(
      this.observerEntries.map(async ({ observer }) => {
        try {
          await observer.refresh(tableName, operation, id, ...args);
        } catch {
          // swallow observer errors to mimic production behavior
        }
      })
    );
  }
}

@model()
class Dummy extends Model {
  @id()
  id!: string;

  @prop()
  name?: string;

  constructor(obj?: ModelArg<Dummy>) {
    super(obj);
  }
}

describe("RestService integration", () => {
  beforeAll(() => {
    installCore();
  });

  afterAll(() => {
    uninstallCore();
  });

  const config: HttpConfig = { protocol: "http", host: "localhost" };
  const buildAdapter = () =>
    new TestHttpAdapter(config, `svc-${Math.random()}`);

  test("class getter should throw when no clazz provided", () => {
    const svc = new RestService<any, any, any>(buildAdapter() as any);
    expect(() => (svc as any).class).toThrow(InternalError);
  });

  test("class and pk getters should work when clazz provided", () => {
    const svc = new RestService<Dummy, any, any>(buildAdapter() as any, Dummy);
    expect((svc as any).class).toBe(Dummy);
    expect((svc as any).pk).toBe("id");
    // cached path
    expect((svc as any).pk).toBe("id");
  });

  test("CRUD operations should prepare, delegate to adapter, and revert", async () => {
    const svc = new RestService<Dummy, any, any>(buildAdapter() as any, Dummy);
    const created = await svc.create(new Dummy({ id: "1", name: "A" }));
    expect(created).toBeInstanceOf(Dummy);
    expect(created.id).toBe("1");
    // name comes back from adapter
    expect(created.name).toBe("A");

    const read = await svc.read("2");
    expect(read.id).toBe("2");

    const updated = await svc.update(new Dummy({ id: "3", name: "B" }));
    expect(updated.id).toBe("3");
    expect(updated.name).toBe("B");

    const deleted = await svc.delete("4");
    expect(deleted.id).toBe("4");
  });

  test("Bulk operations createAll/readAll/updateAll/deleteAll", async () => {
    const svc = new RestService<Dummy, any, any>(buildAdapter() as any, Dummy);
    const models = [
      new Dummy({ id: "1", name: "a" }),
      new Dummy({ id: "2", name: "b" }),
    ];

    const created = await svc.createAll(models);
    expect(created).toHaveLength(2);
    expect(created[0]).toBeInstanceOf(Dummy);

    const read = await svc.readAll(["1", "2"]);
    expect(read.map((m) => m.id)).toEqual(["1", "2"]);

    const updated = await svc.updateAll(models);
    expect(updated.map((m) => m.id)).toEqual(["1", "2"]);

    const deleted = await svc.deleteAll(["1", "2"]);
    expect(deleted.map((m) => m.id)).toEqual(["1", "2"]);
  });

  test("observe/unObserve and updateObservers", async () => {
    const svc = new RestService<Dummy, any, any>(buildAdapter() as any, Dummy);

    const calls: any[] = [];
    const okObserver = {
      refresh: async (...args: any[]) => calls.push(["ok", args]),
    };
    const secondObserver = {
      refresh: async (...args: any[]) => calls.push(["second", args]),
    };

    svc.observe(okObserver as any);
    // duplicate should throw
    expect(() => svc.observe(okObserver as any)).toThrow(InternalError);

    svc.observe(secondObserver as any);

    const ctx = new Context();
    await svc.updateObservers("users", "CREATE", "1", ctx as any);
    expect(calls.length).toBe(2);

    // remove ok observer
    svc.unObserve(okObserver as any);
    // removing again should throw
    expect(() => svc.unObserve(okObserver as any)).toThrow(InternalError);
  });
});
