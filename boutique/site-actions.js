import { App } from "./script.js";

/**
 * Registers Registon Craft & Footwear local-only actions with the browser runtime.
 */
class SiteActions {
  /**
   * Register all 6 local-only actions for the boutique page.
   *
   * :param actions: Runtime ActionRegistry facade with register(definition).
   */
  static registerActions(actions) {
    actions.register(SiteActions.getStoreStateAction());
    actions.register(SiteActions.checkItemQuoteAction());
    actions.register(SiteActions.addToBagAction());
    actions.register(SiteActions.setBagQuantitiesAction());
    actions.register(SiteActions.placeBoutiqueOrderAction());
    actions.register(SiteActions.lookUpOrderAction());
  }

  /**
   * Describe the read action for catalog, live stock, fees, bag, and page facts.
   *
   * :return: Action definition.
   */
  static getStoreStateAction() {
    return {
      name: "get_store_state",
      description: "Read the current catalog, live stock by size, courier zones and fees, fragile crate rule, today's date, current bag with bagVersion, latest order summary (no contact PII), and page facts including the Samarkand Express Courier link. Call before answering about products, stock, fees, or bag state, and again in the same turn before placing an order.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => App.page.getState(),
    };
  }

  /**
   * Describe the read-only quote check for one item, size, quantity, and fulfillment.
   *
   * :return: Action definition.
   */
  static checkItemQuoteAction() {
    return {
      name: "check_item_quote",
      description: "Check live stock, parcel weight, dispatch fee, fragile crate fee, and exact total for one item and size without changing the bag. Call when quoting an item for pickup or courier delivery.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["itemId", "size"],
        properties: {
          itemId: {
            type: "string",
            enum: App.page.catalogIds(),
            description: "Catalog item id from website_get_store_state.",
          },
          size: {
            type: "string",
            minLength: 1,
            maxLength: 20,
            description: "Size key offered for the item (for example, 41, M, or one-size).",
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
            description: "Courier zone id from website_get_store_state when fulfillment is courier.",
          },
        },
      },
      execute: (args) => App.page.checkItemQuote(args),
    };
  }

  /**
   * Describe the write action that adds one item and size to the visible bag.
   *
   * :return: Action definition.
   */
  static addToBagAction() {
    return {
      name: "add_to_bag",
      description: "Call it only when the visitor asks, with an id and size from website_get_store_state. Adds quantity of one item and size to the bag within live stock and increments bagVersion. Does not place an order.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["itemId", "size", "quantity"],
        properties: {
          itemId: {
            type: "string",
            enum: App.page.catalogIds(),
            description: "Catalog item id from website_get_store_state.",
          },
          size: {
            type: "string",
            minLength: 1,
            maxLength: 20,
            description: "Size key for the item.",
          },
          quantity: {
            type: "integer",
            minimum: 1,
            maximum: 20,
            description: "Whole-number quantity from 1 to 20.",
          },
        },
      },
      execute: (args) => App.page.addToBag(args),
    };
  }

  /**
   * Describe the write action that atomically updates bag line quantities.
   *
   * :return: Action definition.
   */
  static setBagQuantitiesAction() {
    return {
      name: "set_bag_quantities",
      description: "Call it only when the visitor asks. Atomically updates exact quantities for listed itemId and size pairs (0 removes a line); refuses duplicates or over-stock lines before changing anything.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["lines"],
        properties: {
          lines: {
            type: "array",
            minItems: 1,
            maxItems: 20,
            description: "List of itemId, size, and quantity updates (0 removes).",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["itemId", "size", "quantity"],
              properties: {
                itemId: {
                  type: "string",
                  enum: App.page.catalogIds(),
                  description: "Catalog item id.",
                },
                size: {
                  type: "string",
                  minLength: 1,
                  maxLength: 20,
                  description: "Size key.",
                },
                quantity: {
                  type: "integer",
                  minimum: 0,
                  maximum: 20,
                  description: "Exact quantity (0 removes).",
                },
              },
            },
          },
        },
      },
      execute: (args) => App.page.setBagQuantities(args),
    };
  }

  /**
   * Describe the irreversible order placement action confirmed by the visitor.
   *
   * :return: Action definition.
   */
  static placeBoutiqueOrderAction() {
    return {
      name: "place_boutique_order",
      description: "Place the boutique order for the current bag. Ask first for firstName, lastName, email, phone, fulfillment, and (for courier) zone and address. In the same turn you call it, first call website_get_store_state and wait for its result so expectedVersion and expectedTotalCents are current. The browser asks the visitor to confirm.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: [
          "firstName",
          "lastName",
          "email",
          "phone",
          "fulfillment",
          "expectedVersion",
          "expectedTotalCents",
        ],
        properties: {
          firstName: {
            type: "string",
            maxLength: 100,
            description: "Visitor's first name (1 to 60 chars).",
          },
          lastName: {
            type: "string",
            maxLength: 100,
            description: "Visitor's last name (1 to 60 chars).",
          },
          email: {
            type: "string",
            maxLength: 160,
            description: "Visitor's email address (up to 120 chars).",
          },
          phone: {
            type: "string",
            maxLength: 40,
            description: "Phone with >= 7 digits (digits, spaces, +, -, parentheses; max 25 chars).",
          },
          fulfillment: {
            type: "string",
            enum: ["pickup", "courier"],
            description: "pickup or courier.",
          },
          zone: {
            type: "string",
            maxLength: 60,
            description: "Courier zone id from website_get_store_state when fulfillment is courier.",
          },
          address: {
            type: "string",
            maxLength: 400,
            description: "Samarkand street address (5 to 300 chars) when fulfillment is courier.",
          },
          notes: {
            type: "string",
            maxLength: 400,
            description: "Optional delivery or gift notes (up to 300 chars).",
          },
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "Latest bagVersion in this turn from website_get_store_state or a bag edit after it.",
          },
          expectedTotalCents: {
            type: "integer",
            minimum: 0,
            description: "Expected order total in integer cents.",
          },
        },
      },
      execute: (args) => App.page.placeOrder(args),
    };
  }

  /**
   * Describe the read-only exact order lookup by code and customer last name.
   *
   * :return: Action definition.
   */
  static lookUpOrderAction() {
    return {
      name: "look_up_order",
      description: "Look up an existing boutique order by exact order code (for example, RC-4812) and customer last name without changing the page. Returns safe order items, status, fulfillment, date, and totals without contact PII.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["code", "lastName"],
        properties: {
          code: {
            type: "string",
            maxLength: 40,
            description: "Exact order code, such as RC-4812.",
          },
          lastName: {
            type: "string",
            maxLength: 100,
            description: "Exact customer last name on the order.",
          },
        },
      },
      execute: (args) => App.page.lookUpOrder(args),
    };
  }
}

export const registerActions = SiteActions.registerActions;
