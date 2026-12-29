import { AxiosHttpAdapter } from "../../src/axios";
import { Axios } from "axios";
import { HttpAdapter } from "../../src";
import { HttpConfig } from "../../src";
import { Context, pk } from "@decaf-ts/core";
import { Logging } from "@decaf-ts/logging";
import { Model, required } from "@decaf-ts/decorator-validation";
import { OperationKeys } from "@decaf-ts/db-decorators";

const cfg: HttpConfig = {
  protocol: "http",
  host: "localhost:8080",
};

describe("Axios adapter", function () {
  let adapter: HttpAdapter<any, any, any, any, any>;

  beforeAll(function () {
    adapter = new AxiosHttpAdapter(cfg);
    expect(adapter).toBeDefined();
  });

  let requestMock: any;

  beforeEach(function () {
    jest.clearAllMocks();
    jest.resetAllMocks();
    requestMock = jest.spyOn(adapter.client as Axios, "request");
  });

  class Test extends Model {
    @pk()
    id!: number;

    @required()
    name!: string;

    constructor() {
      super();
    }
  }

  const tableName: string = "test";
  const id: string = "id";
  const record = {
    id: id,
    name: "name",
  };

  it("applies authHeaderResolver and urlTransformer config in request", async function () {
    const hooked = new AxiosHttpAdapter(
      {
        ...cfg,
        authHeaderResolver: () => ({ authorization: "Bearer t" }),
        urlTransformer: (url: string) => url.replace("/statement", ""),
      },
      `hooked-${Math.random()}`
    );
    const spy = jest
      .spyOn(hooked.client as Axios, "request")
      .mockImplementation(async () => ({ status: 200, body: {} }) as any);
    await hooked.request({
      url: "http://x/test/statement/find",
      headers: { "x-own": "1" },
    });
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "http://x/test/find",
        headers: expect.objectContaining({
          authorization: "Bearer t",
          "x-own": "1",
        }),
      })
    );
  });

  it("Properly invokes create", async function () {
    requestMock.mockImplementation(async (details: any) => ({
      status: 200,
      body: {
        method: details.method,
        url: details.url,
        data: details.data,
      },
    }));
    const ctx = new Context().accumulate({
      logger: Logging.for(expect.getState().currentTestName),
      operation: OperationKeys.CREATE,
      affectedTables: [],
    });
    const created = await adapter.create(Test, id, record, ctx);
    expect(created).toBeDefined();
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: `${cfg.protocol}://${cfg.host}/${tableName}/id`,
        method: "POST",
        data: expect.any(String),
      })
    );
  });

  it("Properly invokes read", async function () {
    requestMock.mockImplementation(async (details: any) => ({
      status: 200,
      body: {
        method: details.method,
        url: details.url,
      },
    }));
    const ctx = new Context().accumulate({ logger: Logging.get() });

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const read = await adapter.read(Test, id, ctx);
    // expect(read).toBeDefined();
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: encodeURI(`${cfg.protocol}://${cfg.host}/${tableName}/${id}`),
        method: "GET",
      })
    );
  });

  it("Properly invokes update", async function () {
    requestMock.mockImplementation(async (details: any) => ({
      status: 200,
      body: {
        method: details.method,
        url: details.url,
        data: details.data,
      },
    }));
    const ctx = new Context().accumulate({ logger: Logging.get() });

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const updated = await adapter.update(Test, id, record, ctx);
    // expect(updated).toBeDefined();
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: `${cfg.protocol}://${cfg.host}/${tableName}/${id}`,
        method: "PUT",
        data: expect.stringContaining(`"name":"${record.name}"`),
      })
    );
  });

  it("Properly invokes delete", async function () {
    requestMock.mockImplementation(async (details: any) => ({
      status: 200,
      body: {
        method: details.method,
        url: details.url,
      },
    }));
    const ctx = new Context().accumulate({ logger: Logging.get() });

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const deleted = await adapter.delete(Test, id, ctx);
    // expect(deleted).toBeDefined();
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: encodeURI(`${cfg.protocol}://${cfg.host}/${tableName}/${id}`),
        method: "DELETE",
      })
    );
  });

  it("supports simple get/post/put/delete requests with HttpRequestOptions", async function () {
    requestMock.mockImplementation(async (details: any) => ({
      status: 200,
      body: {
        method: details.method,
        url: details.url,
        data: details.data,
        timeout: details.timeout,
        withCredentials: details.withCredentials,
        responseType: details.responseType,
      },
    }));

    const getResult = await adapter.get("http://localhost:8080/ping", {
      timeout: 1500,
      includeCredentials: true,
      responseType: "json",
      headers: { "x-custom": "1" },
      validateStatus: (status) => status < 500,
      transformResponse: (data) => data,
    });
    expect(getResult).toEqual(
      expect.objectContaining({
        code: 200,
        data: expect.objectContaining({
          method: "GET",
          url: "http://localhost:8080/ping",
          timeout: 1500,
          withCredentials: true,
        }),
      })
    );

    const postResult = await adapter.post(
      "http://localhost:8080/ping",
      { ok: true },
      { includeCredentials: false }
    );
    expect(postResult).toEqual(
      expect.objectContaining({
        code: 200,
        data: expect.objectContaining({
          method: "POST",
          data: { ok: true },
          withCredentials: false,
        }),
      })
    );

    const putResult = await adapter.put(
      "http://localhost:8080/ping",
      { ok: "updated" },
      { timeout: 50 }
    );
    expect(putResult).toEqual(
      expect.objectContaining({
        code: 200,
        data: expect.objectContaining({
          method: "PUT",
          data: { ok: "updated" },
        }),
      })
    );

    const deleteResult = await adapter.delete("http://localhost:8080/ping", {
      headers: { "x-delete": "1" },
    });
    expect(deleteResult).toEqual(
      expect.objectContaining({
        code: 200,
        data: expect.objectContaining({
          method: "DELETE",
          url: "http://localhost:8080/ping",
        }),
      })
    );
  });

  it("idInUrl=false omits id from create and update URLs", async function () {
    const noIdCfg: HttpConfig = {
      protocol: cfg.protocol,
      host: cfg.host,
      idInUrl: false,
    };
    const noIdAdapter = new AxiosHttpAdapter(noIdCfg, `noid-${Math.random()}`);
    const noIdMock = jest.spyOn(noIdAdapter.client as Axios, "request");
    noIdMock.mockImplementation(async (details: any) => ({
      status: 200,
      body: { method: details.method, url: details.url, data: details.data },
    }));
    const ctx = new Context().accumulate({ logger: Logging.get() });

    await noIdAdapter.create(Test, id, record, ctx);
    expect(noIdMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        url: `${cfg.protocol}://${cfg.host}/${tableName}`,
        method: "POST",
      })
    );

    await noIdAdapter.update(Test, id, record, ctx);
    expect(noIdMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        url: `${cfg.protocol}://${cfg.host}/${tableName}`,
        method: "PUT",
      })
    );
  });
});
