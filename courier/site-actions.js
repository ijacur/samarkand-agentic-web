// Registers Samarkand Express Courier's local-only website_* operations with the agent runtime.
// Imports ./script.js by the exact same URL as index.html so agent tools share App.page state.
import { CourierData } from "./js/site-data.js";
import { App } from "./script.js";

/**
 * Describes Samarkand Express Courier's 5 page-local operations for the assistant.
 */
class SiteActions {
  /**
   * Register every local-only courier action with the runtime.
   *
   * :param actions: Runtime registry facade exposing `register(definition)`.
   */
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
    actions.register(SiteActions.quoteDeliveryAction());
    actions.register(SiteActions.scheduleDeliveryAction());
    actions.register(SiteActions.lookUpShipmentAction());
    actions.register(SiteActions.cancelShipmentAction());
  }

  /**
   * Shared schema properties for quoting and scheduling a delivery.
   *
   * :param requireWindow: Whether `timeWindow` description denotes a required pickup slot.
   * :return: JSON Schema properties object.
   */
  static requestProperties(requireWindow = false) {
    return {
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
        description: requireWindow
          ? "Pickup time window: 09:00-12:00, 13:00-17:00, or 18:00-21:00."
          : "Optional pickup window to check slot availability: 09:00-12:00, 13:00-17:00, or 18:00-21:00.",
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
    };
  }

  static readStateAction() {
    return {
      name: "get_courier_state",
      description:
        "Read Samarkand Express Courier zones, base and per-kg rates, service tiers, time windows, limits, today and next 14 bookable days with weekdays, latest page quote/shipment/lookup, and page facts including the Registon Craft & Footwear partner link. Changes nothing. Call before answering about zones, rates, dates, or policies, and again in each turn that needs it.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.readState,
    };
  }

  static readState() {
    return App.page.getState();
  }

  static quoteDeliveryAction() {
    return {
      name: "quote_delivery",
      description:
        "Calculate an itemized courier fee (feeCents, feeFormatted, breakdown, weekend/fragile fees, cancellation policy, and remaining pickup slots). Changes nothing. Call website_get_courier_state first for zone ids and dates.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["zone", "serviceTier", "date", "weightKg", "fragile"],
        properties: SiteActions.requestProperties(false),
      },
      execute: SiteActions.quoteDelivery,
    };
  }

  static quoteDelivery(args) {
    return App.page.quoteDelivery(args);
  }

  static scheduleDeliveryAction() {
    const props = SiteActions.requestProperties(true);
    props.expectedFeeCents = {
      type: "integer",
      minimum: 0,
      maximum: 1000000,
      description: "feeCents from website_quote_delivery in this turn.",
    };
    props.senderFirstName = {
      type: "string",
      maxLength: 100,
      description: "Sender's first name.",
    };
    props.senderLastName = {
      type: "string",
      maxLength: 100,
      description: "Sender's last name.",
    };
    props.senderPhone = {
      type: "string",
      maxLength: 50,
      description: "Sender's contact phone number (at least 7 digits).",
    };
    props.pickupAddress = {
      type: "string",
      maxLength: 240,
      description: "Samarkand street address for pickup.",
    };
    props.recipientName = {
      type: "string",
      maxLength: 120,
      description: "Recipient's full name.",
    };
    props.recipientAddress = {
      type: "string",
      maxLength: 240,
      description: "Samarkand street address for delivery.",
    };
    props.notes = {
      type: "string",
      maxLength: 400,
      description: "Optional delivery notes (up to 300 characters).",
    };
    return {
      name: "schedule_delivery",
      description:
        "Schedule a courier pickup and return its tracking code. First ask for zone, tier, date, window, weight, fragile handling, sender name, phone, pickup address, recipient name, and delivery address. In the turn you call it, first call website_quote_delivery and wait for its result: pass feeCents as expectedFeeCents (results from earlier turns are not kept). The browser asks the visitor to confirm.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: [
          "zone",
          "serviceTier",
          "date",
          "timeWindow",
          "weightKg",
          "fragile",
          "expectedFeeCents",
          "senderFirstName",
          "senderLastName",
          "senderPhone",
          "pickupAddress",
          "recipientName",
          "recipientAddress",
        ],
        properties: props,
      },
      execute: SiteActions.scheduleDelivery,
    };
  }

  static scheduleDelivery(args) {
    return App.page.scheduleDelivery(args);
  }

  static lookUpShipmentAction() {
    return {
      name: "look_up_shipment",
      description:
        "Look up a shipment by tracking code and sender last name. Returns status, route/zone, tier, pickup date and window, fee, and today's cancellation fee and refund (cancellation.refundCents), or ok false if not found. Omits phone, addresses, and notes. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["code", "lastName"],
        properties: {
          code: {
            type: "string",
            maxLength: 12,
            description: "Tracking code from the visitor, such as SM-2041.",
          },
          lastName: {
            type: "string",
            maxLength: 60,
            description: "Sender's last name on the shipment.",
          },
        },
      },
      execute: SiteActions.lookUpShipment,
    };
  }

  static lookUpShipment(args) {
    return App.page.lookUpShipment(args);
  }

  static cancelShipmentAction() {
    return {
      name: "cancel_shipment",
      description:
        "Cancel a scheduled shipment by tracking code and sender last name. In the turn you call it, first call website_look_up_shipment and wait for its result: pass cancellation.refundCents as expectedRefundCents (results from earlier turns are not kept). The site refuses if today's refund changed. The browser asks the visitor to confirm.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["code", "lastName", "expectedRefundCents"],
        properties: {
          code: {
            type: "string",
            maxLength: 12,
            description: "Tracking code from the visitor.",
          },
          lastName: {
            type: "string",
            maxLength: 60,
            description: "Sender's last name on the shipment.",
          },
          expectedRefundCents: {
            type: "integer",
            minimum: 0,
            maximum: 1000000,
            description: "cancellation.refundCents from website_look_up_shipment in this turn.",
          },
        },
      },
      execute: SiteActions.cancelShipment,
    };
  }

  static cancelShipment(args) {
    return App.page.cancelShipment(args);
  }
}

export const registerActions = SiteActions.registerActions;
