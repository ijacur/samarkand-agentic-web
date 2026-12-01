import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { buildToolTable } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { BoutiqueClock } from "../js/site-store.js";
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";
import { StubOption } from "./stub_option.mjs";

export const NETWORK_NAME = "samarkand_boutique";
export const READ_ACTION = "get_store_state";
export const QUOTE_ACTION = "check_item_quote";
export const ADD_ACTION = "add_to_bag";
export const SET_QTY_ACTION = "set_bag_quantities";
export const IRREVERSIBLE_ACTION = "place_boutique_order";
export const LOOKUP_ACTION = "look_up_order";
export const BASE = "http://localhost:8080";
export const CALL_BUDGET = 16000;

// Pin today's date BEFORE the page script boots so all date assertions stay deterministic.
BoutiqueClock.fixedToday = "2026-11-11";

const indexHtml = await readFile(new URL("../index.html", import.meta.url), "utf8");
globalThis.document = StubDocument.fromHtml(indexHtml, `${BASE}/`);
globalThis.Option = StubOption;

// Wire form element defaults & elements map so StubElement.reset() and reportValidity() work.
const checkoutForm = document.getElementById("checkout-form");
const formFieldDefaults = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  fulfillment: "pickup",
  zone: "",
  address: "",
  notes: "",
};
for (const [id, defVal] of Object.entries(formFieldDefaults)) {
  const field = document.getElementById(id);
  field.defaultValue = defVal;
  field.value = defVal;
  checkoutForm.elements[id] = field;
}

const lookupForm = document.getElementById("lookup-form");
for (const id of ["lookup-code", "lookup-last-name"]) {
  const field = document.getElementById(id);
  field.defaultValue = "";
  field.value = "";
  lookupForm.elements[id] = field;
}

export const { App } = await import("../script.js");
export const { registerActions } = await import("../site-actions.js");
export const { AssistantMount } = await import("../site.js");

/**
 * Shared test harness for agentified Registon Craft & Footwear integration tests.
 */
export class SiteHarness {
  static runtimeReviews = [];
  static shownCards = [];
  static answerCard = null;

  /**
   * Load the published network JSON, manifest JSON, and compiled AgentNetwork.
   *
   * :return: {config, manifest, network}.
   */
  static async load() {
    const config = JSON.parse(await readFile(new URL(`../${NETWORK_NAME}.network.json`, import.meta.url), "utf8"));
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    return {
      config,
      manifest,
      network: new AgentNetwork(config, NETWORK_NAME),
    };
  }

  /**
   * Return action registry scope for this test origin.
   *
   * :return: {base, network}.
   */
  static scope() {
    return { base: BASE, network: NETWORK_NAME };
  }

  /**
   * Build an ActionRegistry populated with all site actions.
   *
   * :return: Registered ActionRegistry.
   */
  static async registry() {
    const registry = new ActionRegistry();
    await registerActions({
      register: registry.register.bind(registry, SiteHarness.scope()),
    });
    return registry;
  }

  /**
   * Build a runner context for runAgent and dispatchToolCall.
   *
   * :param loaded: Output of load().
   * :param registry: ActionRegistry.
   * :param model: ScriptedModel instance.
   * :param confirm: Confirmation callback or undefined.
   * :return: Runner context object.
   */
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

  /**
   * Look up a website_* tool on the front agent's tool table.
   *
   * :param loaded: Output of load().
   * :param ctx: Runner context.
   * :param name: Action name without "website_".
   * :return: Tool definition or undefined.
   */
  static async tool(loaded, ctx, name) {
    const spec = loaded.network.getAgentSpec(loaded.network.findFrontMan());
    const table = await buildToolTable(ctx, spec, [], null);
    return table.toolByName.get(`website_${name}`);
  }

  /**
   * Execute the read action directly via the registry and return its result.
   *
   * :param registry: ActionRegistry.
   * :return: Current store state.
   */
  static async readState(registry) {
    const plan = registry.prepare({
      kind: "action",
      action: SiteHarness.ref(registry, READ_ACTION),
      arguments: {},
    });
    const receipts = await registry.execute(plan, SiteHarness.approve, "test-read");
    return receipts[0].result;
  }

  /**
   * Find a registered action ref by name.
   *
   * :param registry: ActionRegistry.
   * :param name: Action name.
   * :return: Action ref URI.
   */
  static ref(registry, name) {
    for (const entry of registry.catalog(SiteHarness.scope())) {
      if (entry.name === name) {
        return entry.ref;
      }
    }
    throw new Error(`Action ${name} is not registered.`);
  }

  /**
   * Approve any confirmation prompt.
   *
   * :return: True.
   */
  static async approve() {
    return true;
  }

  /**
   * Decline any confirmation prompt.
   *
   * :return: False.
   */
  static async decline() {
    return false;
  }

  /**
   * Record calls handed to the runtime's default confirmation handler and decline them.
   *
   * :param items: Pending confirmation items.
   * :return: False.
   */
  static async recordRuntimeReview(items) {
    SiteHarness.runtimeReviews.push(items);
    return false;
  }

  /**
   * Capture resolver for pending consent card promise.
   *
   * :param resolve: Promise resolve function.
   */
  static keepAnswer(resolve) {
    SiteHarness.answerCard = resolve;
  }

  /**
   * Stand in for runtime's consent card prompt in tests.
   *
   * :return: Promise settled via answerCard().
   */
  static pendingCard() {
    document.provide("#ns-msgs .ns-consent", SiteHarness.shownCards);
    return new Promise(SiteHarness.keepAnswer);
  }

  /**
   * Construct a stand-in consent card element with title.
   *
   * :param text: Title text.
   * :return: {card, title}.
   */
  static consentCard(text) {
    const card = new StubElement("div");
    const title = new StubElement("div");
    title.textContent = text;
    card.provide(".ns-consent-title", [title]);
    return { card, title };
  }

  /**
   * Stand in for Element.closest() outside #agent-app.
   *
   * :return: Null.
   */
  static outsideChat() {
    return null;
  }

  /**
   * Reset focus flags on all known document elements.
   */
  static clearFocus() {
    for (const element of document.elements.values()) {
      element.focused = false;
    }
  }

  /**
   * Return ids of elements focused since last clearFocus().
   *
   * :return: Array of element ids.
   */
  static focusedIds() {
    const ids = [];
    for (const [id, element] of document.elements) {
      if (element.focused) {
        ids.push(id);
      }
    }
    return ids;
  }

  /**
   * Clear the bag completely via set_bag_quantities if any items are currently present.
   *
   * :param registry: ActionRegistry.
   */
  static async clearBag(registry) {
    const state = await SiteHarness.readState(registry);
    if (!state.bag.length) {
      return;
    }
    const plan = registry.prepare({
      kind: "action",
      action: SiteHarness.ref(registry, SET_QTY_ACTION),
      arguments: {
        lines: state.bag.map((line) => ({
          itemId: line.itemId,
          size: line.size,
          quantity: 0,
        })),
      },
    });
    const receipts = await registry.execute(plan, SiteHarness.approve, "test-clear-bag");
    assert.equal(receipts[0].result.ok, true);
  }

  /**
   * Put at least one non-empty item in the bag (or reset to deterministic 3-item bag)
   * so place_boutique_order would succeed if confirmed.
   *
   * :param registry: ActionRegistry.
   */
  static async arrangeIrreversibleState(registry) {
    await SiteHarness.clearBag(registry);
    const itemsToAdd = [
      { itemId: "chorsu-boots", size: "38", quantity: 1 },
      { itemId: "suzan-jacket", size: "L", quantity: 1 },
      { itemId: "rishton-bowl-pair", size: "one-size", quantity: 1 },
    ];
    for (const args of itemsToAdd) {
      const plan = registry.prepare({
        kind: "action",
        action: SiteHarness.ref(registry, ADD_ACTION),
        arguments: args,
      });
      const receipts = await registry.execute(plan, SiteHarness.approve, "test-arrange");
      assert.equal(receipts[0].result.ok, true, receipts[0].result.reason);
    }
  }

  /**
   * Build valid courier order arguments matching the current state's bagVersion and total.
   *
   * :param state: Current store state from readState().
   * :param overrides: Optional argument overrides.
   * :return: Valid place_boutique_order arguments.
   */
  static irreversibleArguments(state, overrides = {}) {
    const zoneId = overrides.zone || "city-center";
    const fulfillment = overrides.fulfillment || "courier";
    const zone = state.zones.find((z) => z.id === zoneId);
    const dispatch = fulfillment === "courier" && zone ? zone.dispatchFeeCents : 0;
    const fragile = fulfillment === "courier" && state.bagHasFragile ? state.fragileCrateFeeCents : 0;
    return {
      firstName: "  Laylo  ",
      lastName: "  Mirzayeva  ",
      email: "laylo.mirzayeva@example.com",
      phone: "+998 90 444-11-22",
      fulfillment,
      zone: fulfillment === "courier" ? zoneId : "",
      address: fulfillment === "courier" ? "27 Registon Square, Samarkand" : "",
      notes: "Deliver after 15:00 please.",
      expectedVersion: state.bagVersion,
      expectedTotalCents: state.bagSubtotalCents + dispatch + fragile,
      ...overrides,
    };
  }

  /**
   * Return one refused argument set per validation rule of checkOrder().
   *
   * :param state: Current store state from readState().
   * :return: Array of invalid argument objects.
   */
  static refusedCalls(state) {
    const base = SiteHarness.irreversibleArguments(state);
    return [
      { ...base, expectedVersion: state.bagVersion + 1 },
      { ...base, expectedVersion: state.bagVersion - 1 },
      { ...base, expectedTotalCents: base.expectedTotalCents + 100 },
      { ...base, firstName: "   " },
      { ...base, firstName: "F".repeat(61) },
      { ...base, lastName: "   " },
      { ...base, lastName: "L".repeat(61) },
      { ...base, email: "   " },
      { ...base, email: "invalid-email" },
      { ...base, email: `${"e".repeat(110)}@example.com` },
      { ...base, phone: "123456" },
      { ...base, phone: "1234567a" },
      { ...base, phone: "1".repeat(26) },
      { ...base, zone: "" },
      { ...base, zone: "nonexistent-zone" },
      { ...base, address: "1234" },
      { ...base, address: "A".repeat(301) },
      { ...base, notes: "N".repeat(301) },
    ];
  }

  /**
   * Open AssistantMount.review() for one item, assert heading focus, and press button or Escape.
   *
   * :param item: Action item waiting for confirmation.
   * :param label: Button text or null for Escape.
   * :return: Promise resolving to confirmation boolean.
   */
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

  /**
   * Read bridge actions exposed by bridge/agent-manifest.json and bridge/bridge-actions.js.
   *
   * :return: Map of action name to definition.
   */
  static async bridgeActions() {
    const byName = new Map();
    let bridge = null;
    try {
      bridge = JSON.parse(await readFile(new URL("../bridge/agent-manifest.json", import.meta.url), "utf8"));
    } catch {
      return byName;
    }
    const mod = (bridge.actions || {}).module;
    if (!mod) {
      return byName;
    }
    const loaded = await import(new URL(`../bridge/${mod}`, import.meta.url).href);
    const definitions = [];
    await loaded.registerActions({ register: definitions.push.bind(definitions) });
    for (const definition of definitions) {
      byName.set(definition.name, definition);
    }
    return byName;
  }
}
