import { Model, type ModelConstructor } from "@decaf-ts/decorator-validation";
import { Metadata } from "@decaf-ts/decoration";
import { BaseError, DBKeys, InternalError } from "@decaf-ts/db-decorators";
import { ModelService, Repo, Repository, Service } from "@decaf-ts/core";

export function toDecafError(
  error: unknown,
  fallbackMessage: string
): BaseError {
  if (error instanceof BaseError) return error;
  return new InternalError(
    error instanceof Error
      ? `${fallbackMessage}: ${error.message}`
      : fallbackMessage
  );
}

export function resolvePersistence<T extends Model<boolean>>(
  ModelConstr: ModelConstructor<T>
): Repo<T> | ModelService<T> {
  try {
    return Service.get<ModelService<T>>(ModelConstr);
  } catch {
    try {
      return ModelService.getService(ModelConstr) as ModelService<T>;
    } catch {
      return Repository.forModel(ModelConstr) as Repo<T>;
    }
  }
}

export function getRouteParametersFromModel<T extends Model<any>>(
  ModelClazz: ModelConstructor<T>
): {
  path: string;
  description: string;
  keys: string[];
  getPK: (...params: Array<string | number>) => string;
} {
  const pk = Model.pk(ModelClazz) as keyof Model<any>;
  const composed = Metadata.get(ModelClazz, Metadata.key(DBKeys.COMPOSED, pk));
  const composedKeys = composed?.args ?? [];
  const uniqueKeys: string[] =
    Array.isArray(composedKeys) && composedKeys.length > 0
      ? Array.from(new Set<string>(composedKeys.map((key: any) => String(key))))
      : [String(pk)];
  const description = Metadata.description(ModelClazz) ?? "";
  const path = `:${uniqueKeys.join("/:")}`;
  return {
    path,
    description,
    keys: uniqueKeys,
    getPK: (...params: Array<string | number>) =>
      composed?.separator ? params.join(composed.separator) : params.join(""),
  };
}
