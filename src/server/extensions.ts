import {
  ExtensionInstallation,
  Metadata,
  registerExtensionPack,
} from "@decaf-ts/decoration";
import { Adapter, Context } from "@decaf-ts/core";
import { Model } from "@decaf-ts/decorator-validation";
import { modelHooks } from "./hooks/introspection";
import { registerHttpLogParams } from "./logging/params";
import { registerRamTransformer } from "./transformers/ram";
import { PACKAGE_NAME, VERSION } from "../version";
import {
  contextToResponse,
  flavoursToTransform,
  transformerFor,
} from "./introspection";

/**
 * @description Extension pack identifier for `@decaf-ts/for-http`
 * @summary Name used when registering the for-http server extension pack with the decoration registry
 * @const FOR_HTTP_EXTENSION
 * @memberOf module:for-http/server
 */
export const FOR_HTTP_EXTENSION = "@decaf-ts/for-http";

let registration: ReturnType<typeof registerExtensionPack> | undefined;
let libraryRegistered = false;

/**
 * @description Registers the package version in decoration metadata
 * @summary Temporarily allows metadata re-registration, registers the package name and version, and restores the previous policy in a `finally` block so the global flag cannot leak when registration throws. Runs once per module instance.
 * @function registerLibraryVersion
 * @memberOf module:for-http/server
 */
function registerLibraryVersion(): void {
  if (libraryRegistered) return;
  Metadata.allowReregistration(true);
  try {
    Metadata.registerLibrary(PACKAGE_NAME, VERSION);
  } finally {
    Metadata.allowReregistration(false);
  }
  libraryRegistered = true;
}

/**
 * @description Installs the for-http server extension pack
 * @summary Registers the package version, registers the HTTP log parameters and RAM transformer, and exposes the model hooks, adapter transformer statics and context response extension. Idempotent: repeated calls return the existing installation.
 * @returns {ExtensionInstallation} The active extension installation handle.
 * @function installForHttp
 * @memberOf module:for-http/server
 */
export function installForHttp(): ExtensionInstallation {
  registerLibraryVersion();
  registerHttpLogParams();
  registerRamTransformer();
  if (!registration) {
    registration = registerExtensionPack({
      name: FOR_HTTP_EXTENSION,
      statics: {
        Model: {
          hooks: modelHooks,
        },
        Adapter: {
          transformerFor,
          flavoursToTransform,
        },
      },
      prototype: {
        Context: {
          toResponse: contextToResponse,
        },
      },
    });
  }
  return registration.install({ Model, Adapter, Context });
}

/**
 * @description Uninstalls the for-http server extension pack
 * @summary Disposes the active installation and clears cached registration so a later install re-registers the extension.
 * @function uninstallForHttp
 * @memberOf module:for-http/server
 */
export function uninstallForHttp(): void {
  registration?.dispose();
  registration = undefined;
}
