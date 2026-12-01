// Integration tests for courier/bridge/bridge-actions.js and courier/bridge/schedule-window.js.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CourierClock, CourierStore } from "../js/site-store.js";
import { ACTIVE_BOUTIQUE_ORIGIN, SiteHarness } from "./site_harness.mjs";
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";
import { StubParser } from "./stub_parser.mjs";

const { registerActions } = await import("../bridge/bridge-actions.js");
const { ScheduleWindow } = await import("../bridge/schedule-window.js");

const PAGE_HTML = await readFile(new URL("../index.html", import.meta.url), "utf8");

class BridgeActionsTest {
  static OWN_ORIGIN = "http://localhost:8081";
  static PAGE_ONLY = ["lastQuote", "latestShipment", "lookupPanel"];
  static WINDOW_ACTION = "schedule_courier_from_partner";

  static async shared() {
    const definitions = [];
    await registerActions({ register: definitions.push.bind(definitions) });
    const byName = new Map();
    for (const def of definitions) byName.set(def.name, def);
    return byName;
  }

  static async page() {
    const registry = await SiteHarness.registry();
    const byName = new Map();
    for (const entry of registry.entries.values()) byName.set(entry.name, entry);
    return byName;
  }

  static async fetchPage(url) {
    if (String(url).endsWith("/index.html")) {
      return new Response(PAGE_HTML, { status: 200 });
    }
    return new Response("Not found", { status: 404 });
  }

  static async withPage(definition, args) {
    const saved = {
      fetch: globalThis.fetch,
      parser: globalThis.DOMParser,
      fill: StubParser.fill,
    };
    globalThis.fetch = BridgeActionsTest.fetchPage;
    globalThis.DOMParser = StubParser;
    StubParser.url = `${SiteHarness.BASE}/`;
    StubParser.fill = (page) => {
      const link = new StubElement("a");
      link.textContent = "Registon Craft & Footwear";
      link.href = `${ACTIVE_BOUTIQUE_ORIGIN}/`;
      const note = page.getElementById("boutique-partner-note");
      note.textContent = "Need handmade crafts or footwear? Order from our partner Registon Craft & Footwear.";
      note.append(link);
    };
    try {
      return await definition.execute(args);
    } finally {
      globalThis.fetch = saved.fetch;
      StubParser.fill = saved.fill;
      if (saved.parser === undefined) delete globalThis.DOMParser;
      else globalThis.DOMParser = saved.parser;
    }
  }

  static async testSharedReadsArePublicAndMatchPageNames() {
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    const page = await BridgeActionsTest.page();
    const shared = await BridgeActionsTest.shared();
    assert.deepEqual([...shared.keys()], ["get_courier_state", "quote_delivery", BridgeActionsTest.WINDOW_ACTION]);

    for (const name of ["get_courier_state", "quote_delivery"]) {
      const def = shared.get(name);
      assert.equal(def.effect, "read");
      assert.equal(def.availability, "bridge");
      assert.deepEqual(def.callerOrigins, ["*"]);
      assert.ok(manifest.actions.agentTools.includes(name));
      assert.ok(page.has(name));
      assert.deepEqual(def.inputSchema, page.get(name).inputSchema);
    }
  }

  static async testStateReadMatchesPageWithoutPageOnlyState() {
    const page = await BridgeActionsTest.page();
    const shared = await BridgeActionsTest.shared();
    const pageState = await page.get("get_courier_state").execute({});
    const bridgeState = await BridgeActionsTest.withPage(shared.get("get_courier_state"), {});
    for (const key of Object.keys(bridgeState)) {
      assert.deepEqual(bridgeState[key], pageState[key], `${key} differs from page state.`);
    }
    assert.ok(bridgeState.pageFacts?.boutiquePartner?.links[0]?.href === `${ACTIVE_BOUTIQUE_ORIGIN}/`);
    for (const key of BridgeActionsTest.PAGE_ONLY) {
      assert.equal(bridgeState[key], undefined, `Bridge state must omit ${key}.`);
    }
  }

  static async testStateReadNeedsBrowserAndNeverFetchesInNode() {
    const shared = await BridgeActionsTest.shared();
    const savedFetch = globalThis.fetch;
    let fetchCalled = false;
    globalThis.fetch = async () => {
      fetchCalled = true;
      return new Response("", { status: 200 });
    };
    try {
      await assert.rejects(shared.get("get_courier_state").execute({}), /needs a browser/);
      assert.equal(fetchCalled, false, "DOMParser check must happen before fetch().");
    } finally {
      globalThis.fetch = savedFetch;
    }
  }

  static async testQuoteDeliveryMatchesPage() {
    const page = await BridgeActionsTest.page();
    const shared = await BridgeActionsTest.shared();
    const args = {
      zone: "airport-rail",
      serviceTier: "express",
      date: "2026-11-14",
      timeWindow: "13:00-17:00",
      weightKg: 4.5,
      fragile: true,
    };
    const bridgeQuote = await shared.get("quote_delivery").execute(args);
    const pageQuote = await page.get("quote_delivery").execute(args);
    assert.equal(bridgeQuote.ok, true);
    assert.deepEqual(bridgeQuote, pageQuote);
  }

  static async testScheduleWindowDefinitionAndNoPiiSchema() {
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    const shared = await BridgeActionsTest.shared();
    const def = shared.get(BridgeActionsTest.WINDOW_ACTION);
    assert.equal(def.effect, "irreversible");
    assert.equal(def.availability, "bridge");
    assert.equal(def.confirmsInWindow, true);
    assert.deepEqual(def.callerOrigins, [ACTIVE_BOUTIQUE_ORIGIN]);
    assert.deepEqual(def.callerOrigins, manifest.allowed_peers);
    assert.equal(def.inputSchema.additionalProperties, false);
    assert.deepEqual(def.inputSchema.required, [
      "zone",
      "serviceTier",
      "date",
      "timeWindow",
      "weightKg",
      "fragile",
      "expectedFeeCents",
    ]);
    assert.deepEqual(Object.keys(def.inputSchema.properties), [
      "zone",
      "serviceTier",
      "date",
      "timeWindow",
      "weightKg",
      "fragile",
      "expectedFeeCents",
      "parcelSummary",
    ]);
    assert.ok(!JSON.stringify(def.inputSchema).includes('"pattern"'));
    assert.ok(def.description.includes("never ask for them"));
    assert.ok(manifest.actions.agentTools.includes(BridgeActionsTest.WINDOW_ACTION));
  }

  static testScheduleWindowRefusesInvalidRequestsBeforeOpening() {
    CourierClock.fixedToday = SiteHarness.TODAY;
    const baseReq = {
      zone: "city-center",
      serviceTier: "express",
      date: "2026-11-14",
      timeWindow: "13:00-17:00",
      weightKg: 3.2,
      fragile: true,
      expectedFeeCents: 2100,
    };
    const badRequests = [
      { ...baseReq, expectedFeeCents: 1800 },
      { ...baseReq, date: "2026-11-10" },
      { ...baseReq, date: "2026-11-26" },
      { ...baseReq, weightKg: 31.0 },
      { ...baseReq, zone: "unknown" },
    ];
    for (const req of badRequests) {
      const res = ScheduleWindow.start(req, { callerOrigin: ACTIVE_BOUTIQUE_ORIGIN });
      assert.equal(res.ok, false, `Expected refusal for ${JSON.stringify(req)}`);
      assert.ok(res.reason);
    }
  }

  static async testScheduleWindowFormSubmitAndCancelOmitPii() {
    CourierClock.fixedToday = SiteHarness.TODAY;
    const savedDoc = globalThis.document;
    const winDoc = new StubDocument(null, new Set(), `${SiteHarness.BASE}/bridge/action-bridge.html`);
    winDoc.head = new StubElement("head");
    globalThis.document = winDoc;

    try {
      const req = {
        zone: "city-center",
        serviceTier: "express",
        date: "2026-11-14",
        timeWindow: "13:00-17:00",
        weightKg: 3.2,
        fragile: true,
        expectedFeeCents: 2100,
        parcelSummary: "Silk carpet runner",
      };

      // First test cancelling in the window ("Don't dispatch")
      const cancelPromise = ScheduleWindow.start(req, { callerOrigin: ACTIVE_BOUTIQUE_ORIGIN });
      const cancelBtn = winDoc.body.querySelectorAll("button").find((b) => b.textContent === "Don't dispatch");
      assert.ok(cancelBtn, "Expected 'Don\\'t dispatch' button.");
      cancelBtn.dispatch("click");
      const cancelled = await cancelPromise;
      assert.equal(cancelled.ok, false);
      assert.match(cancelled.reason, /cancelled/i);

      // Reset body for confirm test
      winDoc.body = new StubElement("body");
      winDoc.head = new StubElement("head");

      const confirmPromise = ScheduleWindow.start(req, { callerOrigin: ACTIVE_BOUTIQUE_ORIGIN });
      const form = winDoc.body.querySelector("form");
      assert.ok(form, "ScheduleWindow did not render a form.");
      form.elements.senderFirstName.value = "Nodira";
      form.elements.senderLastName.value = "Saidova";
      form.elements.senderPhone.value = "+998 90 987 65 43";
      form.elements.pickupAddress.value = "5 Registon Square";
      form.elements.recipientName.value = "Timur Azizov";
      form.elements.recipientAddress.value = "22 Dagbit St";
      form.elements.notes.value = "Ring doorbell twice";
      form.dispatch("submit");

      const result = await confirmPromise;
      assert.deepEqual(Object.keys(result), [
        "ok",
        "code",
        "status",
        "zone",
        "serviceTier",
        "date",
        "dateDisplay",
        "timeWindow",
        "feeFormatted",
        "cancelPolicy",
        "note",
      ]);
      assert.equal(result.ok, true);
      assert.match(result.code, /^SM-[A-Z0-9]{4}$/);
      assert.equal(result.status, "scheduled");
      assert.equal(result.feeFormatted, "$21.00");

      const text = JSON.stringify(result);
      for (const pii of ["Nodira", "Saidova", "+998", "5 Registon", "Timur", "22 Dagbit", "Ring doorbell"]) {
        assert.ok(!text.includes(pii), `ScheduleWindow leaked PII "${pii}" back to caller.`);
      }
    } finally {
      globalThis.document = savedDoc;
    }
  }
}

test("shared bridge reads list exact public schema and match page names", BridgeActionsTest.testSharedReadsArePublicAndMatchPageNames);
test("bridge state read matches page state without page-only state", BridgeActionsTest.testStateReadMatchesPageWithoutPageOnlyState);
test("bridge state read checks DOMParser before fetch", BridgeActionsTest.testStateReadNeedsBrowserAndNeverFetchesInNode);
test("bridge quote_delivery matches page quote_delivery", BridgeActionsTest.testQuoteDeliveryMatchesPage);
test("ScheduleWindow is boutique-only, confirms in window, and has zero PII in schema", BridgeActionsTest.testScheduleWindowDefinitionAndNoPiiSchema);
test("ScheduleWindow refuses invalid requests before opening any window", BridgeActionsTest.testScheduleWindowRefusesInvalidRequestsBeforeOpening);
test("ScheduleWindow form handles cancel and confirm without leaking typed PII", BridgeActionsTest.testScheduleWindowFormSubmitAndCancelOmitPii);
