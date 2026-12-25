import { it } from "@decaf-ts/for-testing";
import { generateIndexes } from "@decaf-ts/for-couchdb";
import { WebhookDelivery } from "../../src/server/hooks/models/WebhookDelivery";
import { WebhookEventRecord } from "../../src/server/hooks/models/WebhookEventRecord";

describe("webhook model id self-index declarations", () => {
  it("generates the WebhookDelivery id self-index", () => {
    const generated = generateIndexes([WebhookDelivery]);
    const selfIndex = generated.find(
      (idx) => idx.name === "webhook_deliveries_id_index"
    );
    expect(selfIndex).toBeDefined();
    expect(selfIndex?.index.fields).toEqual(["??table", "id"]);
  });

  it("generates the WebhookEventRecord id self-index", () => {
    const generated = generateIndexes([WebhookEventRecord]);
    const selfIndex = generated.find(
      (idx) => idx.name === "webhook_events_id_index"
    );
    expect(selfIndex).toBeDefined();
    expect(selfIndex?.index.fields).toEqual(["??table", "id"]);
  });
});
