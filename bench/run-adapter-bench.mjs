#!/usr/bin/env node
/* global process, Buffer */
/**
 * Opt-in adapter benchmark runner (SAA-5402 / P1-9a).
 *
 * Starts a local HTTP mock server and compares decaf RestService (Axios HTTP
 * adapter) operations against direct axios calls to the same endpoints:
 * single CRUD, 100-row bulk CRUD, and filtered aggregates / group-by. No
 * external service or network access is required.
 *
 * Commands (from the `for-http` package root):
 *   node bench/run-adapter-bench.mjs --update   # snapshot baseline
 *   node bench/run-adapter-bench.mjs --check    # ratio-based regression gate
 *   node bench/run-adapter-bench.mjs            # measure + print only
 */
import { createRequire } from "node:module";
import http from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
require("reflect-metadata");

const scriptDir = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(scriptDir, "..");
const baselinePath = join(
  packageRoot,
  "tests",
  "fixtures",
  "bench",
  "http-mock-baseline.json"
);
const args = new Set(process.argv.slice(2));
const updateBaseline = args.has("--update");
const checkBaseline = args.has("--check");

const axios = require("axios");
const core = require("@decaf-ts/core");
const dv = require("@decaf-ts/decorator-validation");
const decoration = require("@decaf-ts/decoration");
const httpPkg = require("@decaf-ts/for-http");
const axiosPkg = require("@decaf-ts/for-http/axios");
const { RestService } = httpPkg;
const { AxiosHttpAdapter } = axiosPkg;
const { prop } = decoration;
const { Model, model, required } = dv;
const { Condition } = core;
const packageJson = JSON.parse(
  readFileSync(join(packageRoot, "package.json"), "utf8")
);

Model.setBuilder(Model.fromModel);

const DATASET_ROWS = Number(process.env.HTTP_BENCH_ROWS || "10000");
const BULK_SIZE = Number(process.env.HTTP_BENCH_BULK || "100");
const tableName = "bench_items_http";
const tablePath = "/bench-items-http";

function decorateProperty(clazz, name, designType, ...decorators) {
  Reflect.metadata("design:type", designType)(clazz.prototype, name);
  prop()(clazz.prototype, name);
  for (const decorator of decorators) decorator(clazz.prototype, name);
}

let BenchItem = class BenchItem extends Model {
  constructor(arg) {
    super(arg);
  }
};
BenchItem = model()(BenchItem);
core.table(tableName)(BenchItem);
decorateProperty(BenchItem, "id", String, core.pk({ type: String }));
decorateProperty(BenchItem, "name", String, required());
decorateProperty(BenchItem, "bucket", String, required());
decorateProperty(BenchItem, "counter", Number, required());

function item(id, name, bucket, counter) {
  return new BenchItem({ id, name, bucket, counter });
}

const store = new Map();
for (let index = 0; index < DATASET_ROWS; index += 1) {
  const id = `base-${index}`;
  store.set(id, {
    id,
    name: `name-base-${index}`,
    bucket: `bucket${index % 10}`,
    counter: index,
  });
}

function send(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolveBody(raw ? JSON.parse(raw) : undefined);
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function filteredDocs(threshold) {
  const docs = [];
  for (const doc of store.values()) {
    if (Number(doc.counter) > threshold) docs.push(doc);
  }
  return docs;
}

function aggregateStatement(method, params) {
  if (method === "countOf") return store.size;
  if (method === "countByCounterBigger") {
    return filteredDocs(Number(params[0])).length;
  }
  if (method === "sumOf") {
    let sum = 0;
    for (const doc of store.values()) sum += Number(doc[params[0]]);
    return sum;
  }
  if (method === "sumByCounterCounterBigger") {
    let sum = 0;
    for (const doc of filteredDocs(Number(params[0]))) {
      sum += Number(doc.counter);
    }
    return sum;
  }
  if (method === "avgOf") {
    let sum = 0;
    for (const doc of store.values()) sum += Number(doc[params[0]]);
    return store.size ? sum / store.size : 0;
  }
  if (method === "avgByCounterCounterBigger") {
    const docs = filteredDocs(Number(params[0]));
    let sum = 0;
    for (const doc of docs) sum += Number(doc.counter);
    return docs.length ? sum / docs.length : 0;
  }
  if (method === "groupOf" || method === "groupBy") {
    const field = params[0];
    const grouped = {};
    for (const doc of store.values()) {
      const key = doc[field];
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(doc);
    }
    return grouped;
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    const segments = url.pathname.split("/").filter(Boolean);
    if (segments[0] !== "bench-items-http") {
      return send(res, 404, { error: "not found" });
    }
    const method = (req.method || "GET").toUpperCase();

    if (segments[1] === "statement") {
      if (method !== "GET") return send(res, 405, { error: "method" });
      const value = aggregateStatement(segments[2], segments.slice(3));
      if (value === null) return send(res, 404, { error: "statement" });
      return send(res, 200, value);
    }

    if (segments[1] === "bulk") {
      if (method === "GET" || method === "DELETE") {
        const ids = url.searchParams.getAll("ids");
        const found = [];
        for (const id of ids) {
          const doc = store.get(id);
          if (doc) found.push(doc);
        }
        if (method === "DELETE") {
          for (const doc of found) store.delete(doc.id);
        }
        return send(res, 200, found);
      }
      const body = await readBody(req);
      const records = Array.isArray(body) ? body : [];
      if (method === "POST") {
        for (const record of records) {
          const id = String(record.id);
          store.set(id, { ...record, id });
        }
        return send(res, 200, records);
      }
      if (method === "PUT") {
        for (const record of records) {
          const id = String(record.id);
          store.set(id, { ...(store.get(id) || {}), ...record, id });
        }
        return send(res, 200, records);
      }
      return send(res, 405, { error: "method" });
    }

    if (segments.length === 2) {
      const id = decodeURIComponent(segments[1]);
      if (method === "GET") {
        const doc = store.get(id);
        return doc ? send(res, 200, doc) : send(res, 404, { error: "missing" });
      }
      if (method === "PUT") {
        const body = await readBody(req);
        const existing = store.get(id);
        if (!existing) return send(res, 404, { error: "missing" });
        const next = { ...existing, ...body, id };
        store.set(id, next);
        return send(res, 200, next);
      }
      if (method === "DELETE") {
        const existing = store.get(id);
        if (!existing) return send(res, 404, { error: "missing" });
        store.delete(id);
        return send(res, 200, existing);
      }
      return send(res, 405, { error: "method" });
    }

    if (segments.length === 1) {
      if (method === "POST") {
        const body = await readBody(req);
        const id = String(body.id);
        const record = { ...body, id };
        store.set(id, record);
        return send(res, 200, record);
      }
      if (method === "GET") {
        return send(res, 200, Array.from(store.values()));
      }
      return send(res, 405, { error: "method" });
    }

    return send(res, 404, { error: "not found" });
  } catch (error) {
    return send(res, 500, { error: error.message });
  }
});

await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
const port = server.address().port;
const host = `127.0.0.1:${port}`;
const baseURL = `http://${host}`;
const directHttp = axios.create({ baseURL });

const adapter = new AxiosHttpAdapter({ protocol: "http", host }, `bench_http_${port}`);
const repo = new RestService(adapter, BenchItem);

function percentile(sorted, pct) {
  if (!sorted.length) return 0;
  const rank = Math.round((pct / 100) * (sorted.length - 1));
  return sorted[rank];
}

function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function summarize(samples, samplesCount, warmup, batch) {
  const sorted = [...samples].sort((a, b) => a - b);
  const totalMs = samples.reduce((sum, value) => sum + value, 0) * batch;
  const p50Ms = percentile(sorted, 50);
  const operations = samplesCount * batch;
  return {
    iterations: samplesCount,
    batch,
    operations,
    warmup,
    totalMs: round(totalMs, 3),
    msPerOp: round(p50Ms, 5),
    opsPerSec: p50Ms > 0 ? round(1000 / p50Ms, 1) : 0,
    p50Ms: round(p50Ms, 5),
    p95Ms: round(percentile(sorted, 95), 5),
    p99Ms: round(percentile(sorted, 99), 5),
    meanMs: round(totalMs / operations, 5),
    minMs: round(sorted[0] ?? 0, 5),
    maxMs: round(sorted[sorted.length - 1] ?? 0, 5),
  };
}

async function measureAsync(label, { samples, warmup, batch }, fn) {
  for (let index = 0; index < warmup; index += 1) {
    for (let inner = 0; inner < batch; inner += 1) {
      const ok = await fn(index * batch + inner);
      if (ok !== 1) {
        throw new Error(`${label}: self-check failed during warmup`);
      }
    }
  }
  const samplesOut = [];
  for (let index = 0; index < samples; index += 1) {
    const base = index * batch;
    const start = process.hrtime.bigint();
    let okCount = 0;
    for (let inner = 0; inner < batch; inner += 1) {
      okCount += (await fn(base + inner)) === 1 ? 1 : 0;
    }
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    if (okCount !== batch) {
      throw new Error(`${label}: self-check failed during sample ${index}`);
    }
    samplesOut.push(elapsedMs / batch);
  }
  return summarize(samplesOut, samples, warmup, batch);
}

const selfChecks = {};

// Roundtrip self-check through the decaf stack and the raw HTTP endpoints.
const roundtrip = await repo.create(item("roundtrip-0", "roundtrip", "bucket0", 7));
selfChecks["crud.create"] = roundtrip.id === "roundtrip-0";
selfChecks["crud.read"] = (await repo.read("roundtrip-0")).counter === 7;
const updated = await repo.update(
  item("roundtrip-0", "roundtrip-updated", "bucket1", 9)
);
selfChecks["crud.update"] =
  updated.counter === 9 && updated.name === "roundtrip-updated";
const deleted = await repo.delete("roundtrip-0");
selfChecks["crud.delete"] = deleted.id === "roundtrip-0";

function seedRows(prefix, count, counterOffset = 0) {
  for (let index = 0; index < count; index += 1) {
    const id = `${prefix}-${index}`;
    store.set(id, {
      id,
      name: `name-${prefix}-${index}`,
      bucket: `bucket${index % 10}`,
      counter: counterOffset + index,
    });
  }
}

const readCount = 100;
const updateCount = 50;
const deleteCount = (50 + 5) * 5;
const bulkDeleteOps = 12;
seedRows("read", readCount, 100000);
seedRows("update", updateCount, 200000);
seedRows("delete-decaf", deleteCount, 300000);
seedRows("delete-direct", deleteCount, 400000);
seedRows("bulk-read", BULK_SIZE, 500000);
seedRows("bulk-update", BULK_SIZE, 600000);
seedRows("bulk-delete-decaf", (bulkDeleteOps + 1) * BULK_SIZE, 700000);
seedRows("bulk-delete-direct", (bulkDeleteOps + 1) * BULK_SIZE, 800000);

const idList = (prefix, count) =>
  Array.from({ length: count }, (_, index) => `${prefix}-${index}`);

let decafCreateIndex = 0;
let directCreateIndex = 0;
let decafDeleteIndex = 0;
let directDeleteIndex = 0;
let decafBulkCreateIndex = 0;
let directBulkCreateIndex = 0;
let decafBulkUpdateIndex = 0;
let directBulkUpdateIndex = 0;
let decafBulkDeleteIndex = 0;
let directBulkDeleteIndex = 0;

const bulkQuery = (ids) =>
  `${tablePath}/bulk?${ids.map((id) => `ids=${encodeURIComponent(id)}`).join("&")}`;

const crudWorkloads = {
  "crud.create": {
    config: { samples: 50, warmup: 5, batch: 5 },
    decaf: async () => {
      const index = decafCreateIndex++;
      const model = item(
        `decaf-create-${index}`,
        `name-${index}`,
        "bucket0",
        index
      );
      const created = await repo.create(model);
      return created.id === model.id ? 1 : 0;
    },
    direct: async () => {
      const index = directCreateIndex++;
      const response = await directHttp.post(tablePath, {
        id: `direct-create-${index}`,
        name: `name-${index}`,
        bucket: "bucket0",
        counter: index,
      });
      return response.data.id === `direct-create-${index}` ? 1 : 0;
    },
  },
  "crud.read": {
    config: { samples: 50, warmup: 5, batch: 5 },
    decaf: async (index) => {
      const slot = index % readCount;
      const model = await repo.read(`read-${slot}`);
      return model && model.counter === 100000 + slot ? 1 : 0;
    },
    direct: async (index) => {
      const slot = index % readCount;
      const response = await directHttp.get(`${tablePath}/read-${slot}`);
      return Number(response.data.counter) === 100000 + slot ? 1 : 0;
    },
  },
  "crud.update": {
    config: { samples: 40, warmup: 4, batch: 3 },
    decaf: async (index) => {
      const slot = index % updateCount;
      const id = `update-${slot}`;
      const counter = 210000 + slot + (index >= updateCount ? 1000 : 0);
      const response = await repo.update(
        item(id, `updated-${slot}`, "bucket2", counter)
      );
      return response.counter === counter ? 1 : 0;
    },
    direct: async (index) => {
      const slot = index % updateCount;
      const id = `update-${slot}`;
      const counter = 210000 + slot + (index >= updateCount ? 1000 : 0);
      const response = await directHttp.put(`${tablePath}/${id}`, {
        id,
        name: `updated-${slot}`,
        bucket: "bucket2",
        counter,
      });
      return Number(response.data.counter) === counter ? 1 : 0;
    },
  },
  "crud.delete": {
    config: { samples: 50, warmup: 5, batch: 5 },
    decaf: async () => {
      const id = `delete-decaf-${decafDeleteIndex++}`;
      const response = await repo.delete(id);
      return response.id === id ? 1 : 0;
    },
    direct: async () => {
      const id = `delete-direct-${directDeleteIndex++}`;
      const response = await directHttp.delete(`${tablePath}/${id}`);
      return response.data.id === id ? 1 : 0;
    },
  },
  "bulk.createAll.100": {
    config: { samples: 15, warmup: 2, batch: 1 },
    decaf: async () => {
      const base = decafBulkCreateIndex * BULK_SIZE;
      decafBulkCreateIndex += 1;
      const models = Array.from({ length: BULK_SIZE }, (_, offset) => {
        const index = base + offset;
        return item(
          `decaf-bulk-create-${index}`,
          `bulk-${index}`,
          `bucket${index % 10}`,
          index
        );
      });
      const created = await repo.createAll(models);
      return created.length === BULK_SIZE ? 1 : 0;
    },
    direct: async () => {
      const base = directBulkCreateIndex * BULK_SIZE;
      directBulkCreateIndex += 1;
      const records = Array.from({ length: BULK_SIZE }, (_, offset) => {
        const index = base + offset;
        return {
          id: `direct-bulk-create-${index}`,
          name: `bulk-${index}`,
          bucket: `bucket${index % 10}`,
          counter: index,
        };
      });
      const response = await directHttp.post(`${tablePath}/bulk`, records);
      return response.data.length === BULK_SIZE ? 1 : 0;
    },
  },
  "bulk.readAll.100": {
    config: { samples: 20, warmup: 2, batch: 1 },
    decaf: async () => {
      const models = await repo.readAll(idList("bulk-read", BULK_SIZE));
      return models.length === BULK_SIZE ? 1 : 0;
    },
    direct: async () => {
      const response = await directHttp.get(
        bulkQuery(idList("bulk-read", BULK_SIZE))
      );
      return response.data.length === BULK_SIZE ? 1 : 0;
    },
  },
  "bulk.updateAll.100": {
    config: { samples: 15, warmup: 2, batch: 1 },
    decaf: async () => {
      const round = decafBulkUpdateIndex++;
      const models = idList("bulk-update", BULK_SIZE).map((id, offset) =>
        item(id, `bulk-updated-${round}-${offset}`, "bucket3", 620000 + offset)
      );
      const updated = await repo.updateAll(models);
      return updated.length === BULK_SIZE ? 1 : 0;
    },
    direct: async () => {
      const round = directBulkUpdateIndex++;
      const records = idList("bulk-update", BULK_SIZE).map((id, offset) => ({
        id,
        name: `bulk-updated-${round}-${offset}`,
        bucket: "bucket3",
        counter: 620000 + offset,
      }));
      const response = await directHttp.put(`${tablePath}/bulk`, records);
      return response.data.length === BULK_SIZE ? 1 : 0;
    },
  },
  "bulk.deleteAll.100": {
    config: { samples: bulkDeleteOps, warmup: 1, batch: 1 },
    decaf: async () => {
      const base = decafBulkDeleteIndex * BULK_SIZE;
      decafBulkDeleteIndex += 1;
      const ids = Array.from(
        { length: BULK_SIZE },
        (_, offset) => `bulk-delete-decaf-${base + offset}`
      );
      const deleted = await repo.deleteAll(ids);
      return deleted.length === BULK_SIZE ? 1 : 0;
    },
    direct: async () => {
      const base = directBulkDeleteIndex * BULK_SIZE;
      directBulkDeleteIndex += 1;
      const ids = Array.from(
        { length: BULK_SIZE },
        (_, offset) => `bulk-delete-direct-${base + offset}`
      );
      const response = await directHttp.delete(bulkQuery(ids));
      return response.data.length === BULK_SIZE ? 1 : 0;
    },
  },
};

const measured = {};
for (const [id, workload] of Object.entries(crudWorkloads)) {
  const decafStats = await measureAsync(
    `${id} decaf`,
    workload.config,
    workload.decaf
  );
  const directStats = await measureAsync(
    `${id} direct`,
    workload.config,
    workload.direct
  );
  measured[id] = {
    decaf: decafStats,
    direct: directStats,
    ratio: round(decafStats.p50Ms / directStats.p50Ms, 3),
  };
}

const THRESHOLD = Math.floor(DATASET_ROWS / 2);
const filtered = filteredDocs(THRESHOLD);
const expectedCount = filtered.length;
const expectedSum = filtered.reduce(
  (sum, doc) => sum + Number(doc.counter),
  0
);
const expectedAvg = expectedCount > 0 ? expectedSum / expectedCount : 0;
const expectedGroups = new Set(filtered.map((doc) => doc.bucket));
selfChecks["aggregate.dataset"] =
  expectedCount > 0 && expectedSum > 0 && expectedAvg > 0;

const aggregateWorkloads = {
  "aggregate.count.filtered": {
    config: { samples: 25, warmup: 3, batch: 4 },
    decaf: async () => {
      const value = await repo
        .count()
        .where(Condition.attr("counter").gt(THRESHOLD))
        .execute();
      return value === expectedCount ? 1 : 0;
    },
    direct: async () => {
      const response = await directHttp.get(
        `${tablePath}/statement/countByCounterBigger/${THRESHOLD}`
      );
      return Number(response.data) === expectedCount ? 1 : 0;
    },
  },
  "aggregate.sum.filtered": {
    config: { samples: 25, warmup: 3, batch: 4 },
    decaf: async () => {
      const value = await repo
        .sum("counter")
        .where(Condition.attr("counter").gt(THRESHOLD))
        .execute();
      return Number(value) === expectedSum ? 1 : 0;
    },
    direct: async () => {
      const response = await directHttp.get(
        `${tablePath}/statement/sumByCounterCounterBigger/${THRESHOLD}`
      );
      return Number(response.data) === expectedSum ? 1 : 0;
    },
  },
  "aggregate.avg.filtered": {
    config: { samples: 25, warmup: 3, batch: 4 },
    decaf: async () => {
      const value = await repo
        .avg("counter")
        .where(Condition.attr("counter").gt(THRESHOLD))
        .execute();
      return Math.abs(Number(value) - expectedAvg) < 1e-6 ? 1 : 0;
    },
    direct: async () => {
      const response = await directHttp.get(
        `${tablePath}/statement/avgByCounterCounterBigger/${THRESHOLD}`
      );
      return Math.abs(Number(response.data) - expectedAvg) < 1e-6 ? 1 : 0;
    },
  },
  "aggregate.groupBy": {
    config: { samples: 8, warmup: 1, batch: 1 },
    decaf: async () => {
      const grouped = await repo.groupOf("bucket");
      return Object.keys(grouped).length === expectedGroups.size ? 1 : 0;
    },
    direct: async () => {
      const response = await directHttp.get(
        `${tablePath}/statement/groupOf/bucket`
      );
      return Object.keys(response.data).length === expectedGroups.size ? 1 : 0;
    },
  },
};

for (const [id, workload] of Object.entries(aggregateWorkloads)) {
  const decafStats = await measureAsync(
    `${id} decaf`,
    workload.config,
    workload.decaf
  );
  const directStats = await measureAsync(
    `${id} direct`,
    workload.config,
    workload.direct
  );
  measured[id] = {
    decaf: decafStats,
    direct: directStats,
    ratio: round(decafStats.p50Ms / directStats.p50Ms, 3),
  };
}

selfChecks["bulk.createAll"] = true;
selfChecks["bulk.readAll"] = true;
selfChecks["bulk.updateAll"] = true;
selfChecks["bulk.deleteAll"] = true;
selfChecks["aggregate.count.filtered"] = true;
selfChecks["aggregate.sum.filtered"] = true;
selfChecks["aggregate.avg.filtered"] = true;
selfChecks["aggregate.groupBy"] = true;

await new Promise((resolveClose) => server.close(resolveClose));

const payload = {
  schemaVersion: "adapter-bench@1",
  issue: "SAA-5402",
  module: packageJson.name,
  version: packageJson.version,
  adapter: "http",
  dialect: "local-http-mock",
  datasetRows: DATASET_ROWS,
  bulkSize: BULK_SIZE,
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpu: cpus()[0]?.model ?? "unknown",
    generatedAt: new Date().toISOString(),
  },
  reproduction: "npm run build && node bench/run-adapter-bench.mjs --update",
  methodology:
    "Built CJS artifacts. Local Node HTTP mock server on 127.0.0.1; decaf RestService with AxiosHttpAdapter vs direct axios calls to the same REST/statement endpoints. Batched samples via process.hrtime.bigint() after warmup; every operation validates its response. Ratio-based and opt-in only; no CI gate by default.",
  budgets: {
    latencyRegressionRatio: 3.0,
    targetMemoryCrudOverheadRatio: 2.0,
    targetRemoteCrudOverheadRatio: 1.15,
  },
  selfChecks,
  workloads: measured,
};

if (updateBaseline) {
  mkdirSync(dirname(baselinePath), { recursive: true });
  writeFileSync(baselinePath, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(`updated baseline ${baselinePath}`);
}

if (checkBaseline) {
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
  const failures = [];
  for (const [id, current] of Object.entries(payload.workloads)) {
    const reference = baseline.workloads?.[id];
    if (!reference) {
      failures.push(`${id}: missing from baseline (run bench:adapter:update)`);
      continue;
    }
    for (const variant of ["decaf", "direct"]) {
      const currentP50 = current[variant].p50Ms;
      const referenceP50 = reference[variant]?.p50Ms;
      if (!referenceP50 || currentP50 <= 0) continue;
      const ratio = currentP50 / referenceP50;
      const limit = baseline.budgets?.latencyRegressionRatio ?? 3.0;
      if (ratio > limit) {
        failures.push(
          `${id}.${variant}: p50 ${currentP50}ms is ${ratio.toFixed(2)}x baseline ${referenceP50}ms (limit ${limit}x)`
        );
      }
    }
  }
  for (const id of Object.keys(baseline.workloads || {})) {
    if (!payload.workloads[id]) {
      failures.push(`${id}: present in baseline but missing from current run`);
    }
  }
  for (const [check, ok] of Object.entries(payload.selfChecks)) {
    if (!ok) failures.push(`self-check failed: ${check}`);
  }
  if (failures.length) {
    console.error("http adapter benchmark regression check failed:");
    for (const failure of failures) console.error(` - ${failure}`);
    process.exit(1);
  }
  console.log(
    `http adapter benchmark check passed (${Object.keys(payload.workloads).length} workloads)`
  );
}

console.log(
  JSON.stringify(
    {
      schemaVersion: payload.schemaVersion,
      module: payload.module,
      dialect: payload.dialect,
      datasetRows: payload.datasetRows,
      selfChecks: payload.selfChecks,
      workloads: Object.fromEntries(
        Object.entries(payload.workloads).map(([id, value]) => [
          id,
          {
            decafOpsPerSec: value.decaf.opsPerSec,
            directOpsPerSec: value.direct.opsPerSec,
            decafP50Ms: value.decaf.p50Ms,
            directP50Ms: value.direct.p50Ms,
            overheadRatio: value.ratio,
          },
        ])
      ),
    },
    null,
    2
  )
);
