/**
 * @description HTTP client module for REST API interactions
 * @summary This module provides classes and utilities for interacting with REST APIs.
 * It exposes repository and service classes for making HTTP requests, along with
 * type definitions and adapters for different HTTP clients. The module includes
 * {@link RestRepository} and {@link RestService} for API interactions.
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
export * from "./server/extensions";
export * from "./version";
