// Actions shared by Samarkand Express Courier with partner sites through its action bridge.
// Runs in a hidden frame (or popup window for ScheduleWindow) with no main page DOM,
// importing site-data.js and site-store.js directly so zero page DOM references occur.
import { CourierData } from "../js/site-data.js";
import { CourierStore } from "../js/site-store.js";
import { trustedHtml } from "../runtime/trusted-types.js";
import { ScheduleWindow } from "./schedule-window.js";

/**
 * Registers public courier reads (`get_courier_state`, `quote_delivery`) and the
 * partner-authorized pickup scheduling window (`schedule_courier_from_partner`).
 */
class BridgeActions {
  /** Public reads return only published rates, zones, dates, and page facts. */
  static EVERY_SITE = ["*"];

  /** Index page URL relative to this bridge module. */
  static PAGE = new URL("../index.html", import.meta.url).href;

  /**
   * Register shared bridge actions with the bridge registry.
   *
   * :param actions: Bridge registry facade with `register(definition)`.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.readStateAction());
    actions.register(BridgeActions.quoteDeliveryAction());
    actions.register(ScheduleWindow.definition());
  }

  static readStateAction() {
    return {
      name: "get_courier_state",
      description:
        "Read Samarkand Express Courier zones, base and per-kg rates, service tiers, time windows, limits, today and next 14 bookable days with weekdays, and public page facts including the Registon Craft & Footwear link. Changes nothing. Call before answering about zones, rates, or dates.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: BridgeActions.readState,
    };
  }

  static async readState() {
    const page = await BridgeActions.readPage(BridgeActions.PAGE);
    return Object.assign(CourierStore.publicSiteState(), {
      pageFacts: CourierData.factsIn(page),
    });
  }

  static quoteDeliveryAction() {
    return {
      name: "quote_delivery",
      description:
        "Calculate an itemized courier fee (feeCents, feeFormatted, breakdown, weekend/fragile fees, cancellation policy, and remaining pickup slots) without changing state. Call get_courier_state first for zone ids and dates.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["zone", "serviceTier", "date", "weightKg", "fragile"],
        properties: {
          zone: {
            type: "string",
            enum: CourierData.zoneIds(),
            description: "Delivery zone id from website_get_courier_state.",
          },
          serviceTier: {
            type: "string",
            enum: CourierData.tierIds(),
            description: "Service tier id: standard or express.",
          },
          date: {
            type: "string",
            format: "date",
            description: "Pickup date as YYYY-MM-DD (today through 14 days ahead).",
          },
          timeWindow: {
            type: "string",
            enum: CourierData.TIME_WINDOWS.slice(),
            description: "Optional pickup window to check slot availability: 09:00-12:00, 13:00-17:00, or 18:00-21:00.",
          },
          weightKg: {
            type: "number",
            minimum: 0,
            maximum: 100,
            description: "Parcel weight in kilograms (0.1 to 30.0).",
          },
          fragile: {
            type: "boolean",
            description: "True if fragile parcel handling (+$3.50) is requested.",
          },
        },
      },
      execute: BridgeActions.quoteDelivery,
    };
  }

  static quoteDelivery(args) {
    return new CourierStore().quoteDelivery(args);
  }

  /**
   * Fetch and parse index.html using Trusted Types and a `<base>` tag so link hrefs
   * resolve relative to the site root. Checks `DOMParser` before `fetch()` so Node
   * environments fail fast without issuing network calls.
   *
   * :param url: Page URL to fetch.
   * :return: Parsed document.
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
