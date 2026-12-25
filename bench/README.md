# Adapter benchmarks (`for-http`)

Opt-in benchmark harness for the HTTP adapter (`AxiosHttpAdapter` +
`RestService`), SAA-5402 / plan P1-9a. Starts a local Node HTTP mock server
and compares decaf operations against direct `axios` calls to the same REST
and prepared-statement endpoints. Scripts, fixtures, and documentation only —
no runtime or default test-run changes.

## Commands

Run from this package root after building (`npm run build`):

```sh
npm run bench:adapter          # measure, self-check and print (no writes)
npm run bench:adapter:check    # ratio-based regression check against the fixture
npm run bench:adapter:update   # overwrite tests/fixtures/bench/http-mock-baseline.json
```

No external service or network access is required: the runner binds a mock
server to `127.0.0.1` on an ephemeral port and closes it at exit. Optional
tuning: `HTTP_BENCH_ROWS` (default 10000) and `HTTP_BENCH_BULK` (default 100).
The benchmark is never part of `test`, `test:all`, or CI.

## Files

- `bench/run-adapter-bench.mjs` — benchmark harness: in-memory mock server
  (`/bench-items-http` CRUD + `/bulk` + `/statement/*` aggregates), decaf vs
  direct axios workloads, self-checks, snapshot/check logic.
- `tests/fixtures/bench/http-mock-baseline.json` — committed baseline snapshot
  (`adapter-bench@1`, issue SAA-5402).

## What is measured

| Workload | decaf (`RestService`) | direct axios |
| --- | --- | --- |
| `crud.create` / `read` / `update` / `delete` | `Repository` CRUD via `AxiosHttpAdapter` | `POST`/`GET`/`PUT`/`DELETE` to the same mock routes |
| `bulk.createAll.100` / `readAll` / `updateAll` / `deleteAll` | bulk repository calls (`/bulk` routes) | one axios request per bulk route |
| `aggregate.count.filtered` / `.sum.filtered` / `.avg.filtered` | `repo.count()/sum()/avg()` with `Condition.gt` (statement URLs) | direct `GET` to the same statement URL |
| `aggregate.groupBy` | `repo.groupOf("bucket")` | direct `GET` to `/statement/groupOf/bucket` |

Every timed operation checks its returned id/record/count/sum/avg/group keys;
a mismatch aborts the run and the snapshot records `selfChecks`.

## Thresholds and budgets

- `latencyRegressionRatio: 3.0` — each variant's p50 may not exceed 3.0x its
  snapshot baseline in `--check` mode. Local HTTP timings are sensitive to
  event-loop/host jitter, so the bound is looser than the SQL/in-memory
  adapters; `--check` is opt-in and same-machine.
- `targetMemoryCrudOverheadRatio: 2.0` and
  `targetRemoteCrudOverheadRatio: 1.15` — recorded plan targets. Current
  decaf/direct `ratio` values are captured as evidence; `--check` gates
  regressions, not the aspirational target, until P1 performance items land.
- Baselines are machine-dependent: `--check` is intended for the same
  machine/runner as the snapshot and is opt-in (never a default CI gate).

## Plan P1-5b / P1-2 / P1-3 / P2-6 consumption

P1-5b (`SAA-5411`) uses `bulk.updateAll.100`; P1-2/P1-3/P2-6 use the single
CRUD and aggregate workloads. Refresh the snapshot through the normal commit
gate after each change.
