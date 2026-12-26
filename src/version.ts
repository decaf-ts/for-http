/**
 * @description Current version of the for-http module
 * @summary Version identifier for the module
 * @const VERSION
 */
export const VERSION = "##VERSION##";

/**
 * @description Represents the current commit hash of the module build.
 * @summary Stores the current git commit hash for the package. The build replaces
 * the placeholder with the actual commit hash at publish time.
 * @const COMMIT
 */
export const COMMIT = "##COMMIT##";

/**
 * @description Represents the full version string of the module.
 * @summary Stores the semver version and commit hash for the package.
 * The build replaces the placeholder with the actual `<version>-<commit>` value at publish time.
 * @const FULL_VERSION
 */
export const FULL_VERSION = "##FULL_VERSION##";

/**
 * @description Stores the current package name
 * @summary A constant representing the `@decaf-ts/for-http` package name used when registering the library version with decoration metadata
 * @const PACKAGE_NAME
 * @memberOf module:for-http
 */
export const PACKAGE_NAME = "##PACKAGE##";
