import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { StubDOMParser } from "./stub_parser.mjs";

const { registerActions } = await import("../bridge/bridge-actions.js");
const originsConfig = JSON.parse(readFileSync(new URL("../../origins.config.json", import.meta.url), "utf8"));
const activeCourierOrigin = originsConfig[originsConfig.active].courierOrigin;

test("bridge-actions exposes only get_store_state and check_item_quote as bridge reads with *", async () => {
  const registry = new ActionRegistry();
  const scope = { base: "http://localhost:8080", network: "samarkand_boutique" };
  await registerActions({ register: registry.register.bind(registry, scope) });

  const catalog = registry.catalog(scope);
  assert.deepEqual(
    catalog.map((e) => e.name).sort(),
    ["check_item_quote", "get_store_state"],
  );
  for (const entry of catalog) {
    assert.equal(entry.effect, "read");
    assert.equal(entry.availability, "bridge");
    const internal = registry.entries.get(entry.ref);
    assert.deepEqual(internal.callerOrigins, ["*"]);
  }
});

test("bridge get_store_state checks DOMParser before calling fetch and extracts real page facts", async () => {
  const registry = new ActionRegistry();
  const scope = { base: "http://localhost:8080", network: "samarkand_boutique" };
  await registerActions({ register: registry.register.bind(registry, scope) });

  const getStateRef = registry.catalog(scope).find((e) => e.name === "get_store_state").ref;
  const origFetch = globalThis.fetch;
  const origDomParser = globalThis.DOMParser;

  // 1. Without DOMParser, fetch must NEVER be called!
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("fetch should not be called when DOMParser is missing");
  };
  delete globalThis.DOMParser;
  try {
    const plan = registry.prepare({ kind: "action", action: getStateRef, arguments: {} });
    const receipts = await registry.execute(plan, async () => true, "bridge-no-domparser");
    assert.equal(receipts[0].status, "unknown");
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = origFetch;
  }

  // 2. With StubDOMParser + mocked local HTML fetch, extract catalog + page facts + partner link, zero bag/orders
  const { readFile } = await import("node:fs/promises");
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  globalThis.DOMParser = StubDOMParser;
  globalThis.fetch = async () => new Response(html, { status: 200, headers: { "content-type": "text/html" } });

  try {
    const plan = registry.prepare({ kind: "action", action: getStateRef, arguments: {} });
    const receipts = await registry.execute(plan, async () => true, "bridge-with-domparser");
    assert.equal(receipts[0].status, "succeeded");
    const res = receipts[0].result;
    assert.equal(res.catalog.length, 6);
    assert.equal(res.zones.length, 4);
    assert.equal(Object.hasOwn(res, "bag"), false);
    assert.equal(Object.hasOwn(res, "latestOrder"), false);
    assert.equal(Object.hasOwn(res, "orders"), false);
    assert.ok(res.pageFacts.text.includes("Samarkand"));
    assert.deepEqual(res.pageFacts.links, [
      { text: "Samarkand Express Courier", href: `${activeCourierOrigin}/` },
    ]);
  } finally {
    globalThis.fetch = origFetch;
    if (origDomParser === undefined) {
      delete globalThis.DOMParser;
    } else {
      globalThis.DOMParser = origDomParser;
    }
  }
});

test("bridge check_item_quote uses a fresh BoutiqueStore and quotes item delivery accurately", async () => {
  const registry = new ActionRegistry();
  const scope = { base: "http://localhost:8080", network: "samarkand_boutique" };
  await registerActions({ register: registry.register.bind(registry, scope) });

  const quoteRef = registry.catalog(scope).find((e) => e.name === "check_item_quote").ref;
  const plan = registry.prepare({
    kind: "action",
    action: quoteRef,
    arguments: {
      itemId: "registon-boots",
      size: "42",
      quantity: 1,
    },
  });
  const outOfStock = await registry.execute(plan, async () => true, "bridge-quote-oos");
  assert.equal(outOfStock[0].status, "succeeded");
  assert.equal(outOfStock[0].result.ok, false);

  const validPlan = registry.prepare({
    kind: "action",
    action: quoteRef,
    arguments: {
      itemId: "lagan-tea-set",
      size: "one-size",
      quantity: 1,
      fulfillment: "courier",
      zone: "old-city",
    },
  });
  const validQuote = await registry.execute(validPlan, async () => true, "bridge-quote-valid");
  assert.equal(validQuote[0].status, "succeeded");
  assert.equal(validQuote[0].result.ok, true);
  assert.equal(validQuote[0].result.totalCents, 10600);
  assert.equal(validQuote[0].result.totalFormatted, "$106.00");
});

test("importing script.js inside an empty bridge body document does not crash", async () => {
  const { StubDocument } = await import("./stub_document.mjs");
  const prevDoc = globalThis.document;
  globalThis.document = StubDocument.fromHtml("<!doctype html><html><head></head><body></body></html>", "http://localhost:8080/bridge/action-bridge.html");
  try {
    const mod = await import(`../script.js?bridgeCheck=${Date.now()}`);
    assert.equal(mod.App.page, null);
    assert.equal(typeof mod.factsIn, "function");
  } finally {
    globalThis.document = prevDoc;
  }
});
