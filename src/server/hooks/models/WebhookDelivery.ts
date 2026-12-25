import {
  column,
  createdAt,
  index,
  OrderDirection,
  pk,
  table,
  updatedAt,
  uuid,
} from "@decaf-ts/core";
import { description, prop } from "@decaf-ts/decoration";
import {
  date,
  Model,
  model,
  type ModelArg,
  option,
  required,
} from "@decaf-ts/decorator-validation";
import { WebhookStatus } from "../constants";

/**
 * @description Webhook delivery persistence model
 * @summary Stores one delivery attempt per `(event, subscription)` pair. Index declarations support due-delivery polling and fallback id lookups: `id` has a self-index; `eventId` and `topic` each pair their own field with `["createdAt", "id"]` (`[eventId, createdAt, id]`, `[topic, createdAt, id]`); and `status` pairs with `["nextAttemptAt"]` (`[status, nextAttemptAt]`) to serve due-delivery queries. Compositions start after the indexed field so generated index fields are not duplicated.
 * @class WebhookDelivery
 * @extends Model
 * @example
 * const delivery = new WebhookDelivery({
 *   id: "delivery-1",
 *   eventId: "event-1",
 *   subscriptionId: "subscription-1",
 *   topic: "product.created",
 *   targetUrl: "https://example.com/webhooks",
 *   secret: "webhook-secret",
 *   attempts: 0,
 *   maxAttempts: 12,
 *   nextAttemptAt: new Date(),
 *   status: WebhookStatus.PENDING,
 * });
 */
@table("webhook_deliveries")
@model()
export class WebhookDelivery extends Model {
  @pk()
  @uuid()
  @index()
  @description("the delivery id")
  id!: string;

  @column()
  @required()
  @index([OrderDirection.ASC, OrderDirection.DSC])
  @index([OrderDirection.ASC, OrderDirection.DSC], ["createdAt", "id"])
  @description("the event id")
  eventId!: string;

  @column()
  @required()
  @index([OrderDirection.ASC, OrderDirection.DSC])
  @description("the subscription id")
  subscriptionId!: string;

  @column()
  @required()
  @index([OrderDirection.ASC, OrderDirection.DSC])
  @index([OrderDirection.ASC, OrderDirection.DSC], ["createdAt", "id"])
  @description("subscription topic eg <model>.create, <model>.*, etc")
  topic!: string;

  @column()
  @required()
  @description("optional task name for ambiguity")
  targetUrl!: string;

  @column()
  @required()
  @description("subscription secret")
  secret!: string;

  @column()
  @required()
  @description("number of attempts")
  attempts!: number;

  @column()
  @required()
  @description("number of maximum attempts")
  maxAttempts!: number;

  @column()
  @required()
  @date()
  @index([OrderDirection.ASC, OrderDirection.DSC])
  @description("date of next delivery attempt")
  nextAttemptAt!: Date;

  @column()
  @date()
  @index([OrderDirection.ASC, OrderDirection.DSC])
  @description("date of last delivery attempt")
  lastAttemptAt?: Date;

  @column()
  @prop()
  @description("the response received")
  responseStatus?: number;

  @column()
  @prop()
  @description("the response received (if any)")
  responseBody?: string;

  @column()
  @prop()
  @description("the error received (if any)")
  errorMessage?: string;

  @column()
  @required()
  @option(WebhookStatus)
  @index([OrderDirection.ASC, OrderDirection.DSC])
  @index([OrderDirection.ASC, OrderDirection.DSC], ["nextAttemptAt"])
  @description("Status of delivery")
  status!: WebhookStatus;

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

  constructor(arg?: ModelArg<WebhookDelivery>) {
    super(arg);
  }
}
