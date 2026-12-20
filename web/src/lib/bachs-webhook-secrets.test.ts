import assert from "node:assert/strict";
import test from "node:test";
import { checkoutWebhookSecret, collectionWebhookSecret } from "@/lib/bachs";

// Each dashboard webhook endpoint has its own signing secret (Ultracheckout -> CHECKOUT_COMPLETE,
// ultracollection -> COLLECTION_WEBHOOK). Verifying both routes with one secret returned 400 for one of them.
function withEnv<T>(overrides: Record<string, string | undefined>, run: () => T): T {
  const keys = [
    "BACHS_COLLECTION_WEBHOOK_SECRET",
    "BACHS_CHECKOUT_WEBHOOK_SECRET",
    "COLLECTION_WEBHOOK",
    "CHECKOUT_COMPLETE",
    "BACHS_WEBHOOK_SECRET",
    "BACH_WEBHOOK",
  ];
  const saved: Record<string, string | undefined> = {};
  for (const key of keys) saved[key] = process.env[key];
  for (const key of keys) delete process.env[key];
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return run();
  } finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

test("collection events verify with COLLECTION_WEBHOOK and checkout events with CHECKOUT_COMPLETE", () => {
  withEnv({ COLLECTION_WEBHOOK: "whsec_collection", CHECKOUT_COMPLETE: "whsec_checkout", BACH_WEBHOOK: "whsec_legacy" }, () => {
    assert.equal(collectionWebhookSecret(), "whsec_collection");
    assert.equal(checkoutWebhookSecret(), "whsec_checkout");
  });
});

test("the legacy single secret still works when the per-endpoint secret is absent", () => {
  withEnv({ BACH_WEBHOOK: "whsec_legacy" }, () => {
    assert.equal(collectionWebhookSecret(), "whsec_legacy");
    assert.equal(checkoutWebhookSecret(), "whsec_legacy");
  });
  withEnv({ BACHS_WEBHOOK_SECRET: "whsec_new_legacy" }, () => {
    assert.equal(collectionWebhookSecret(), "whsec_new_legacy");
    assert.equal(checkoutWebhookSecret(), "whsec_new_legacy");
  });
});

test("the two secrets do not leak into each other", () => {
  withEnv({ COLLECTION_WEBHOOK: "whsec_collection" }, () => {
    assert.equal(collectionWebhookSecret(), "whsec_collection");
    assert.equal(checkoutWebhookSecret(), "");
  });
  withEnv({ CHECKOUT_COMPLETE: "whsec_checkout" }, () => {
    assert.equal(collectionWebhookSecret(), "");
    assert.equal(checkoutWebhookSecret(), "whsec_checkout");
  });
});
