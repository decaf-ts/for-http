import "@decaf-ts/core";
import { Metadata } from "@decaf-ts/decoration";

/**
 * @description HTTP client module for REST API interactions
 * @summary This module provides classes and utilities for interacting with REST APIs.
 * It exposes repository and service classes for making HTTP requests, along with
 * type definitions and adapters for different HTTP clients. The module includes
 * {@link RestRepository} and {@link RestService} for API interactions.
 *
 * Importing this root entry restores the static import-time contract: it loads
 * `@decaf-ts/core` so core static overrides are present, and it registers the
 * package version with `Metadata.registerLibrary`. The server primitives live
 * under `@decaf-ts/for-http/server` and apply their own static overrides on
 * import. No separate setup step is required; `package.json#sideEffects` lists
 * the root entry and the static override entries that execute on import.
 * @module for-http
 */
export * from "./axios";
export * from "./adapter";
export * from "./errors";
export * from "./constants";
export * from "./HttpPaginator";
export * from "./HttpStatement";
export * from "./RestRepository";
export * from "./RestService";
export * from "./types";
export * from "./event";

import { PACKAGE_NAME, VERSION } from "./version";

export * from "./version";

Metadata.registerLibrary(PACKAGE_NAME, VERSION);
