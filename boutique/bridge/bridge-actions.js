import { BoutiqueData } from "../js/site-data.js";
import { BoutiqueStore } from "../js/site-store.js";
import { factsIn } from "../js/page-facts.js";
import { trustedHtml } from "../runtime/trusted-types.js";

/**
 * Public read-only bridge actions shared with partner agent sites via bridge/action-bridge.html.
 * Never reads visitor bag state, orders, or personal contact records.
 */
class BridgeActions {
  static EVERY_SITE = ["*"];
  static PAGE = new URL("../index.html", import.meta.url).href;

  /**
   * Register the public read-only boutique actions on the bridge.
   *
   * :param actions: Bridge ActionRegistry facade.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.getStoreStateAction());
    actions.register(BridgeActions.checkItemQuoteAction());
  }

  /**
   * Describe the public read-only store state action for partner callers.
   *
   * :return: Action definition.
   */
  static getStoreStateAction() {
    return {
      name: "get_store_state",
      description: "Read the public Registon Craft & Footwear catalog, live stock by size, courier zones and fees, fragile crate rule, today's date, and page facts including the Samarkand Express Courier link. Changes nothing and returns no visitor bag or orders.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: BridgeActions.getStoreState,
    };
  }

  /**
   * Describe the public read-only item quote check for partner callers.
   *
   * :return: Action definition.
   */
  static checkItemQuoteAction() {
    return {
      name: "check_item_quote",
      description: "Quote price, stock availability, parcel weight, dispatch fee, and fragile crate fee for one catalog item and size on a fresh catalog store. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["itemId", "size"],
        properties: {
          itemId: {
            type: "string",
            enum: BoutiqueData.catalogIds(),
            description: "Catalog item id from website_get_store_state.",
          },
          size: {
            type: "string",
            minLength: 1,
            maxLength: 20,
            description: "Size key offered for the item.",
          },
          quantity: {
            type: "integer",
            minimum: 1,
            maximum: 20,
            description: "Whole-number quantity from 1 to 20 (defaults to 1).",
          },
          fulfillment: {
            type: "string",
            enum: ["pickup", "courier"],
            description: "pickup (free) or courier.",
          },
          zone: {
            type: "string",
            maxLength: 40,
            description: "Courier zone id when fulfillment is courier.",
          },
        },
      },
      execute: (args) => new BoutiqueStore().checkItemQuote(args),
    };
  }

  /**
   * Execute the public catalog + page-facts read using a fresh BoutiqueStore.
   *
   * :return: Public catalog state plus parsed HTML page facts.
   */
  static async getStoreState() {
    const page = await BridgeActions.readPage(BridgeActions.PAGE);
    const store = new BoutiqueStore();
    return {
      ...store.getPublicCatalogState(),
      pageFacts: factsIn(page),
    };
  }

  /**
   * Fetch and parse index.html in the browser bridge context with Trusted Types support.
   * Checks DOMParser before fetch so Node test runs fail cleanly without network calls.
   *
   * :param url: Page URL to fetch.
   * :return: Parsed Document with <base> pointing at url.
   */
  static async readPage(url) {
    if (typeof DOMParser === "undefined") {
      throw new Error("Reading the site's page needs a browser.");
    }
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`The site's page answered ${response.status}.`);
    }
    const page = new DOMParser().parseFromString(trustedHtml(await response.text()), "text/html");
    const base = page.createElement("base");
    base.href = url;
    page.head.prepend(base);
    return page;
  }
}

export const registerActions = BridgeActions.registerActions;
