import {
  column,
  createdAt,
  index,
  OrderDirection,
  pk,
  table,
  uuid,
  updatedAt,
} from "@decaf-ts/core";
import { description } from "@decaf-ts/decoration";
import {
  Model,
  model,
  type ModelArg,
  required,
} from "@decaf-ts/decorator-validation";

/**
 * @description Webhook subscription persistence model
 * @summary Stores an external endpoint subscribed to one or more webhook topics. Index declarations include an individual `topic` index and an `active` index composed with `["createdAt", "id"]` (`[active, createdAt, id]`), starting the composition after `active` so the generated fields are not duplicated.
 * @class WebhookSubscription
 * @extends Model
 * @example
 * const subscription = new WebhookSubscription({
 *   id: "subscription-1",
 *   topic: "product.created",
 *   url: "https://example.com/webhooks",
 *   secret: "webhook-secret",
 *   active: true,
 * });
 */
@table("webhook_subscriptions")
@model()
export class WebhookSubscription extends Model {
  @pk()
  @uuid()
  @description("the subscription id")
  id!: string;

  @column()
  @required()
  @index([OrderDirection.ASC, OrderDirection.DSC])
  @description("subscription topic eg <model>.created, <model>.*, etc")
  topic!: string;

  @column()
  @required()
  @description("optional task name for ambiguity")
  url!: string;

  @column()
  @required()
  @description("subscription secret")
  secret!: string;

  // execution
  @column()
  @required()
  @index([OrderDirection.ASC, OrderDirection.DSC], ["createdAt", "id"])
  @description("control the status of the subscription")
  active!: boolean;

  /**
   * @description Creation timestamp for the model
   * @summary Automatically set to the current date and time when the model is created
   */
  @column()
  @createdAt()
  @index([OrderDirection.ASC, OrderDirection.DSC])
  @description("timestamp of creation")
  createdAt!: Date;

  /**
   * @description Last update timestamp for the model
   * @summary Automatically updated to the current date and time whenever the model is modified
   */
  @column()
  @updatedAt()
  @index([OrderDirection.ASC, OrderDirection.DSC])
  @description("timestamp of last update")
  updatedAt!: Date;

  constructor(arg?: ModelArg<WebhookSubscription>) {
    super(arg);
  }
}
