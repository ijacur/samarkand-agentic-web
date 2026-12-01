// Shared setup and helpers for Samarkand Express Courier integration tests.
// node --test runs each file in its own process, so each file gets its own page.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { buildToolTable, dispatchToolCall } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { CourierData } from "../js/site-data.js";
import { CourierClock } from "../js/site-store.js";
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";
import { StubOption } from "./stub_option.mjs";

const originsConfig = JSON.parse(readFileSync(new URL("../../origins.config.json", import.meta.url), "utf8"));
export const ACTIVE_BOUTIQUE_ORIGIN = originsConfig[originsConfig.active].boutiqueOrigin;
export const ACTIVE_COURIER_ORIGIN = originsConfig[originsConfig.active].courierOrigin;

// Pin today's date before loading page scripts so all dates/fees are deterministic.
// 2026-11-11 is a Wednesday.
const TODAY = "2026-11-11";
CourierClock.fixedToday = TODAY;

const BASE = "http://localhost:8081";
const PAGE_HTML = await readFile(new URL("../index.html", import.meta.url), "utf8");

const doc = StubDocument.fromHtml(PAGE_HTML, `${BASE}/`);
// Populate #boutique-partner-note with the partner anchor so factsIn() observes its link in Node tests.
const partnerLink = new StubElement("a");
partnerLink.textContent = "Registon Craft & Footwear";
partnerLink.href = `${ACTIVE_BOUTIQUE_ORIGIN}/`;
const partnerNote = doc.getElementById("boutique-partner-note");
partnerNote.textContent = "Need handmade crafts or footwear? Order from our partner Registon Craft & Footwear.";
partnerNote.append(partnerLink);

globalThis.document = doc;
globalThis.Option = StubOption;

const { registerActions } = await import("../site-actions.js");
const { AssistantMount } = await import("../site.js");
const { App } = await import("../script.js");

/**
 * Runtime test harness driving Samarkand Express Courier's real page code and runtime.
 */
export class SiteHarness {
  static TODAY = TODAY;
  static NETWORK_NAME = "samarkand_courier";
  static BASE = BASE;
  static PAGE_HTML = PAGE_HTML;
  static registerActions = registerActions;
  static AssistantMount = AssistantMount;
  static App = App;
  static runtimeReviews = [];

  static async load() {
    const config = JSON.parse(
      await readFile(new URL(`../${SiteHarness.NETWORK_NAME}.network.json`, import.meta.url), "utf8"),
    );
    const manifest = JSON.parse(
      await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"),
    );
    return {
      config,
      manifest,
      network: new AgentNetwork(config, SiteHarness.NETWORK_NAME),
    };
  }

  static scope() {
    return {
      base: BASE,
      network: SiteHarness.NETWORK_NAME,
    };
  }

  static async registry() {
    const registry = new ActionRegistry();
    await registerActions({
      register: registry.register.bind(registry, SiteHarness.scope()),
    });
    return registry;
  }

  static context(loaded, registry, model, confirm) {
    return {
      network: loaded.network,
      manifest: loaded.manifest,
      actions: registry,
      baseOrigin: BASE,
      displayOrigin: new URL(BASE).host,
      trace: new TraceBus(),
      isTop: true,
      frontMan: loaded.network.findFrontMan(),
      history: [],
      llm: model,
      confirmWebsiteActions: confirm,
    };
  }

  static async tool(loaded, ctx, name) {
    const spec = loaded.network.getAgentSpec(loaded.network.findFrontMan());
    const table = await buildToolTable(ctx, spec, [], null);
    return table.toolByName.get(`website_${name}`);
  }

  static async call(name, args, confirm = SiteHarness.approve) {
    const loaded = await SiteHarness.load();
    const registry = await SiteHarness.registry();
    const ctx = SiteHarness.context(loaded, registry, null, confirm);
    const entry = await SiteHarness.tool(loaded, ctx, name);
    assert.ok(entry, `Front agent is not offered website_${name}.`);
    return dispatchToolCall(ctx, entry, args, null, []);
  }

  static async result(name, args) {
    const receipt = await SiteHarness.call(name, args);
    assert.equal(receipt.status, "succeeded", JSON.stringify(receipt));
    return receipt.result;
  }

  static async state() {
    return SiteHarness.result("get_courier_state", {});
  }

  static async readState(registry) {
    const plan = registry.prepare({
      kind: "action",
      action: SiteHarness.ref(registry, "get_courier_state"),
      arguments: {},
    });
    const receipts = await registry.execute(plan, SiteHarness.approve, "test-read");
    return receipts[0].result;
  }

  static ref(registry, name) {
    for (const entry of registry.catalog(SiteHarness.scope())) {
      if (entry.name === name) return entry.ref;
    }
    throw new Error(`Action ${name} is not registered.`);
  }

  static async approve() {
    return true;
  }

  static async decline() {
    return false;
  }

  static async recordRuntimeReview(items) {
    SiteHarness.runtimeReviews.push(items);
    return false;
  }

  static answerDialog(item, label) {
    const answer = AssistantMount.review([item]);
    const dialog = document.body.children.at(-1);
    assert.equal(dialog?.open, true, "review() did not open the dialog in site.js.");
    const title = dialog.children[0];
    assert.equal(title.textContent, AssistantMount.DIALOGS[item.action].title);
    assert.equal(title.autofocus, true);
    assert.equal(title.tabIndex, -1);
    if (label === null) {
      dialog.pressEscape();
      return answer;
    }
    for (const button of dialog.querySelectorAll("button")) {
      if (button.textContent === label) {
        button.dispatch("click");
        return answer;
      }
    }
    throw new Error(`The dialog has no "${label}" button.`);
  }

  static chatInput() {
    const input = new StubElement("textarea");
    document.provide("#ns-input", [input]);
    return input;
  }

  static clearFocus() {
    for (const element of document.elements.values()) {
      element.focused = false;
    }
  }

  static focusedIds() {
    const ids = [];
    for (const [id, element] of document.elements) {
      if (element.focused) ids.push(id);
    }
    return ids;
  }

  static fillDispatchForm(values) {
    const form = document.getElementById("dispatch-form");
    form.elements = {};
    const fieldMap = {
      zone: "dispatch-zone",
      serviceTier: "dispatch-tier",
      date: "dispatch-date",
      timeWindow: "dispatch-window",
      weightKg: "dispatch-weight",
      fragile: "dispatch-fragile",
      senderFirstName: "dispatch-senderFirstName",
      senderLastName: "dispatch-senderLastName",
      senderPhone: "dispatch-senderPhone",
      pickupAddress: "dispatch-pickupAddress",
      recipientName: "dispatch-recipientName",
      recipientAddress: "dispatch-recipientAddress",
      notes: "dispatch-notes",
    };
    for (const [name, id] of Object.entries(fieldMap)) {
      const el = document.getElementById(id);
      if (name === "fragile") {
        el.type = "checkbox";
        el.checked = Boolean(values.fragile);
        el.defaultChecked = false;
      } else {
        el.value = values[name] === undefined ? "" : String(values[name]);
        if (el.defaultValue === undefined) {
          el.defaultValue = name === "zone" ? "old-city" : name === "serviceTier" ? "standard" : "";
        }
      }
      form.elements[name] = el;
    }
  }

  static allStored() {
    return JSON.parse(JSON.stringify(App.page.store.shipments));
  }

  static stored(code) {
    for (const shipment of App.page.store.shipments) {
      if (shipment.code === code) return JSON.parse(JSON.stringify(shipment));
    }
    return null;
  }

  static otherPeoplesStrings() {
    const strings = [];
    for (const seed of CourierData.SEEDED_SHIPMENTS) {
      strings.push(seed.code, seed.senderFirstName, seed.senderLastName);
    }
    return strings;
  }

  static assertNoOtherRecords(value, allowed = []) {
    const text = JSON.stringify(value);
    for (const secret of SiteHarness.otherPeoplesStrings()) {
      if (!allowed.includes(secret)) {
        assert.ok(!text.includes(secret), `"${secret}" from another visitor's shipment leaked: ${text.slice(0, 300)}`);
      }
    }
  }
}
