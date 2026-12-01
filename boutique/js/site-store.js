import { BoutiqueData } from "./site-data.js";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const PHONE_CHARS_RE = /^[+\d\s()-]+$/;

/**
 * Deterministic calendar clock for boutique orders and date displays.
 */
export class BoutiqueClock {
  static fixedToday = null;

  /**
   * Return today's ISO calendar date (YYYY-MM-DD).
   *
   * :return: ISO date string.
   */
  static today() {
    if (BoutiqueClock.fixedToday) {
      return BoutiqueClock.fixedToday;
    }
    const now = new Date();
    const year = String(now.getFullYear());
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  /**
   * Shift an ISO calendar date by a signed integer number of days.
   *
   * :param iso: Base ISO date (YYYY-MM-DD).
   * :param days: Signed day offset.
   * :return: Shifted ISO date (YYYY-MM-DD).
   */
  static addDays(iso, days) {
    const [year, month, day] = String(iso).split("-").map(Number);
    const utc = new Date(Date.UTC(year, month - 1, day + days));
    return utc.toISOString().slice(0, 10);
  }

  /**
   * Format an ISO calendar date with weekday, for example "Wed, Nov 11, 2026".
   *
   * :param iso: ISO date (YYYY-MM-DD).
   * :return: Formatted date string.
   */
  static format(iso) {
    const [year, month, day] = String(iso).split("-").map(Number);
    const utc = new Date(Date.UTC(year, month - 1, day));
    const weekday = WEEKDAYS[utc.getUTCDay()];
    const monthName = MONTHS[utc.getUTCMonth()];
    return `${weekday}, ${monthName} ${utc.getUTCDate()}, ${utc.getUTCFullYear()}`;
  }
}

/**
 * Round parcel weights to two decimal places to prevent binary float drift.
 *
 * :param weight: Raw floating-point kilogram value.
 * :return: Rounded weight in kilograms.
 */
function roundWeight(weight) {
  return Math.round(weight * 100) / 100;
}

/**
 * Pure domain store for Registon Craft & Footwear inventory, bag, checkout, and order lookup.
 */
export class BoutiqueStore {
  constructor() {
    this.stock = {};
    for (const item of BoutiqueData.CATALOG) {
      this.stock[item.id] = { ...item.sizes };
    }
    this.bag = [];
    this.bagVersion = 0;
    this.latestOrderSummary = null;
    this.nextOrderSeq = 5001;
    this.orders = new Map();
    for (const seed of BoutiqueData.SEEDED_ORDERS) {
      this.orders.set(seed.code, structuredClone(seed));
    }
  }

  /**
   * Validate an item id, size, quantity, and live stock availability.
   *
   * :param rawItemId: Catalog item id.
   * :param rawSize: Item size key.
   * :param quantity: Requested integer quantity.
   * :param options: Validation flags ({ allowZero, existingQty }).
   * :return: {ok: true, item, size, quantity, available} or {ok: false, reason, field}.
   */
  validateItemLine(rawItemId, rawSize, quantity, { allowZero = false, existingQty = null } = {}) {
    const itemId = typeof rawItemId === "string" ? rawItemId.trim() : "";
    const item = BoutiqueData.findItem(itemId);
    if (!item) {
      return { ok: false, reason: `Unknown catalog item "${itemId}".`, field: "itemId" };
    }
    const size = typeof rawSize === "string" ? rawSize.trim() : "";
    if (!Object.hasOwn(item.sizes, size)) {
      return {
        ok: false,
        reason: `Size "${size}" is not offered for ${item.name}. Available sizes: ${Object.keys(item.sizes).join(", ")}.`,
        field: "size",
      };
    }
    const minQty = allowZero ? 0 : 1;
    if (!Number.isInteger(quantity) || quantity < minQty || quantity > BoutiqueData.MAX_LINE_QTY) {
      return {
        ok: false,
        reason: `Quantity for ${item.name} (${size}) must be a whole number from ${minQty} to ${BoutiqueData.MAX_LINE_QTY}.`,
        field: "quantity",
      };
    }
    const available = this.stock[item.id][size];
    if (quantity > 0) {
      if (available === 0) {
        return {
          ok: false,
          reason: `${item.name} in size ${size} is currently out of stock.`,
          field: "size",
        };
      }
      const cumulative = (existingQty ?? 0) + quantity;
      if (cumulative > BoutiqueData.MAX_LINE_QTY) {
        return {
          ok: false,
          reason: `Maximum ${BoutiqueData.MAX_LINE_QTY} units per item and size in the bag.`,
          field: "quantity",
        };
      }
      if (cumulative > available) {
        return {
          ok: false,
          reason: existingQty > 0
            ? `Only ${available} left for ${item.name} in size ${size} (${existingQty} already in your bag).`
            : `Only ${available} left for ${item.name} in size ${size}.`,
          field: "quantity",
        };
      }
    }
    return { ok: true, item, size, quantity, available };
  }

  /**
   * Build a PII-free public order summary from a stored order record.
   *
   * :param record: Internal or seeded order record.
   * :return: Public summary omitting email, phone, address, and notes.
   */
  static toPublicOrderSummary(record) {
    const createdDate = record.daysAgo !== undefined
      ? BoutiqueClock.addDays(BoutiqueClock.today(), -record.daysAgo)
      : record.createdDate;
    return {
      code: record.code,
      firstName: record.firstName,
      lastName: record.lastName,
      status: record.status,
      fulfillment: record.fulfillment,
      zone: record.zone,
      zoneLabel: record.zoneLabel,
      items: structuredClone(record.items),
      summaryLines: record.summaryLines
        ? [...record.summaryLines]
        : record.items.map(
            (line) => `${line.name} (size ${line.size}) x ${line.quantity} — ${line.lineTotalFormatted}`,
          ),
      subtotalCents: record.subtotalCents,
      subtotalFormatted: record.subtotalFormatted,
      dispatchFeeCents: record.dispatchFeeCents,
      dispatchFeeFormatted: record.dispatchFeeFormatted,
      fragileFeeCents: record.fragileFeeCents,
      fragileFeeFormatted: record.fragileFeeFormatted,
      totalCents: record.totalCents,
      totalFormatted: record.totalFormatted,
      totalWeightKg: record.totalWeightKg,
      hasFragile: record.hasFragile,
      createdDate,
      createdDateFormatted: BoutiqueClock.format(createdDate),
    };
  }

  /**
   * Build a JSON-safe snapshot of the public catalog, zones, fees, and today's date.
   * Leaves out visitor-specific bag state and orders so bridges can share it safely.
   *
   * :return: Public catalog and policy state.
   */
  getPublicCatalogState() {
    const today = BoutiqueClock.today();
    const catalog = BoutiqueData.CATALOG.map((item) => {
      const liveSizes = { ...this.stock[item.id] };
      const inStockSizes = Object.entries(liveSizes)
        .filter(([, count]) => count > 0)
        .map(([size]) => size);
      const totalStock = Object.values(liveSizes).reduce((sum, count) => sum + count, 0);
      return {
        id: item.id,
        name: item.name,
        category: item.category,
        priceCents: item.priceCents,
        priceFormatted: item.priceFormatted,
        weightKg: item.weightKg,
        fragile: item.fragile,
        sizes: liveSizes,
        inStockSizes,
        totalStock,
        description: item.description,
      };
    });
    return {
      today,
      todayFormatted: BoutiqueClock.format(today),
      fragileCrateFeeCents: BoutiqueData.FRAGILE_CRATE_FEE_CENTS,
      fragileCrateFeeFormatted: BoutiqueData.formatCents(BoutiqueData.FRAGILE_CRATE_FEE_CENTS),
      maxLineQty: BoutiqueData.MAX_LINE_QTY,
      zones: BoutiqueData.ZONES.map((zone) => ({ ...zone })),
      catalog,
    };
  }

  /**
   * Build a JSON-safe snapshot of public catalog data, the current bag, and the latest
   * order placed in this session (with zero PII).
   *
   * :return: Full store state without other customers' orders or personal contact fields.
   */
  getState() {
    const pub = this.getPublicCatalogState();
    const bagItems = this.bag.map((line) => {
      const item = BoutiqueData.findItem(line.itemId);
      const lineTotalCents = item.priceCents * line.quantity;
      const lineWeightKg = roundWeight(item.weightKg * line.quantity);
      return {
        itemId: item.id,
        name: item.name,
        size: line.size,
        quantity: line.quantity,
        availableStock: this.stock[item.id][line.size],
        unitPriceCents: item.priceCents,
        unitPriceFormatted: item.priceFormatted,
        lineTotalCents,
        lineTotalFormatted: BoutiqueData.formatCents(lineTotalCents),
        weightKg: item.weightKg,
        lineWeightKg,
        fragile: item.fragile,
      };
    });
    const bagCount = bagItems.reduce((sum, line) => sum + line.quantity, 0);
    const bagSubtotalCents = bagItems.reduce((sum, line) => sum + line.lineTotalCents, 0);
    const bagTotalWeightKg = roundWeight(bagItems.reduce((sum, line) => sum + line.lineWeightKg, 0));
    const bagHasFragile = bagItems.some((line) => line.fragile);
    const bagFragileFeeCents = bagItems.length > 0 && bagHasFragile
      ? BoutiqueData.FRAGILE_CRATE_FEE_CENTS
      : 0;
    return {
      ...pub,
      bag: bagItems,
      bagCount,
      bagSubtotalCents,
      bagSubtotalFormatted: BoutiqueData.formatCents(bagSubtotalCents),
      bagTotalWeightKg,
      bagHasFragile,
      bagFragileFeeCents,
      bagFragileFeeFormatted: BoutiqueData.formatCents(bagFragileFeeCents),
      bagVersion: this.bagVersion,
      latestOrder: this.latestOrderSummary ? structuredClone(this.latestOrderSummary) : null,
    };
  }

  /**
   * Quote price, stock availability, weight, and delivery/fragile fees for one item without
   * changing any store state.
   *
   * :param args: Quote request with itemId, size, optional quantity, fulfillment, and zone.
   * :return: Detailed quote or {ok: false, reason, field}.
   */
  checkItemQuote(args = {}) {
    const requestedQty = args.quantity === undefined ? 1 : args.quantity;
    const valid = this.validateItemLine(args.itemId, args.size, requestedQty);
    if (!valid.ok) {
      return valid;
    }
    const fulfillment = args.fulfillment === undefined ? "pickup" : String(args.fulfillment).trim();
    if (fulfillment !== "pickup" && fulfillment !== "courier") {
      return {
        ok: false,
        reason: "Choose fulfillment as pickup or courier.",
        field: "fulfillment",
      };
    }
    let zoneObj = null;
    if (fulfillment === "courier") {
      const zoneId = typeof args.zone === "string" ? args.zone.trim() : "";
      zoneObj = BoutiqueData.findZone(zoneId);
      if (!zoneObj) {
        return {
          ok: false,
          reason: `Select a courier zone: ${BoutiqueData.zoneIds().join(", ")}.`,
          field: "zone",
        };
      }
    }
    const { item, size, quantity, available } = valid;
    const subtotalCents = item.priceCents * quantity;
    const dispatchFeeCents = zoneObj ? zoneObj.dispatchFeeCents : 0;
    const fragileFeeCents = fulfillment === "courier" && item.fragile
      ? BoutiqueData.FRAGILE_CRATE_FEE_CENTS
      : 0;
    const totalCents = subtotalCents + dispatchFeeCents + fragileFeeCents;
    return {
      ok: true,
      itemId: item.id,
      name: item.name,
      size,
      quantity,
      availableStock: available,
      weightKg: item.weightKg,
      totalWeightKg: roundWeight(item.weightKg * quantity),
      fragile: item.fragile,
      fulfillment,
      zone: zoneObj ? zoneObj.id : null,
      zoneLabel: zoneObj ? zoneObj.label : null,
      unitPriceCents: item.priceCents,
      unitPriceFormatted: item.priceFormatted,
      subtotalCents,
      subtotalFormatted: BoutiqueData.formatCents(subtotalCents),
      dispatchFeeCents,
      dispatchFeeFormatted: BoutiqueData.formatCents(dispatchFeeCents),
      fragileFeeCents,
      fragileFeeFormatted: BoutiqueData.formatCents(fragileFeeCents),
      totalCents,
      totalFormatted: BoutiqueData.formatCents(totalCents),
    };
  }

  /**
   * Add a quantity of one item and size to the bag, enforcing cumulative live stock.
   *
   * :param args: Line item with itemId, size, and quantity.
   * :return: Updated store state or {ok: false, reason, field}.
   */
  addToBag(args = {}) {
    const existing = this.bag.find(
      (line) => line.itemId === String(args.itemId || "").trim() && line.size === String(args.size || "").trim(),
    );
    const existingQty = existing ? existing.quantity : 0;
    const valid = this.validateItemLine(args.itemId, args.size, args.quantity, { existingQty });
    if (!valid.ok) {
      return valid;
    }
    const { item, size, quantity } = valid;
    if (existing) {
      existing.quantity = existingQty + quantity;
    } else {
      this.bag.push({ itemId: item.id, size, quantity });
    }
    this.bagVersion += 1;
    return { ok: true, ...this.getState() };
  }

  /**
   * Atomically update exact quantities for listed (itemId, size) pairs.
   * Pre-validates every line and rejects duplicate pairs before changing anything.
   * Setting quantity to 0 removes that line.
   *
   * :param args: Object with lines array [{itemId, size, quantity}].
   * :return: Updated store state or {ok: false, reason, field}.
   */
  setBagQuantities(args = {}) {
    const lines = args.lines;
    if (!Array.isArray(lines) || lines.length === 0) {
      return { ok: false, reason: "Provide at least one item line to update.", field: "lines" };
    }
    const seen = new Set();
    const validated = [];
    for (const rawLine of lines) {
      if (!rawLine || typeof rawLine !== "object") {
        return { ok: false, reason: "Each bag line must be an object.", field: "lines" };
      }
      const valid = this.validateItemLine(rawLine.itemId, rawLine.size, rawLine.quantity, {
        allowZero: true,
      });
      if (!valid.ok) {
        return { ok: false, reason: valid.reason, field: "lines" };
      }
      const pairKey = `${valid.item.id}::${valid.size}`;
      if (seen.has(pairKey)) {
        return {
          ok: false,
          reason: `Duplicate item and size in bag update: ${valid.item.id} (${valid.size}).`,
          field: "lines",
        };
      }
      seen.add(pairKey);
      validated.push({ itemId: valid.item.id, size: valid.size, quantity: valid.quantity });
    }

    for (const entry of validated) {
      const index = this.bag.findIndex(
        (line) => line.itemId === entry.itemId && line.size === entry.size,
      );
      if (entry.quantity === 0) {
        if (index !== -1) {
          this.bag.splice(index, 1);
        }
      } else if (index !== -1) {
        this.bag[index].quantity = entry.quantity;
      } else {
        this.bag.push({ itemId: entry.itemId, size: entry.size, quantity: entry.quantity });
      }
    }
    this.bagVersion += 1;
    return { ok: true, ...this.getState() };
  }

  /**
   * Compute subtotal, dispatch fee, fragile crate fee, weight, and grand total for the
   * current bag and chosen fulfillment method.
   *
   * :param fulfillment: "pickup" or "courier".
   * :param zoneId: Courier zone id when fulfillment is "courier".
   * :return: Totals breakdown object.
   */
  computeTotals(fulfillment, zoneId) {
    let subtotalCents = 0;
    let totalWeightKg = 0;
    let hasFragile = false;
    for (const line of this.bag) {
      const item = BoutiqueData.findItem(line.itemId);
      subtotalCents += item.priceCents * line.quantity;
      totalWeightKg += item.weightKg * line.quantity;
      if (item.fragile) {
        hasFragile = true;
      }
    }
    totalWeightKg = roundWeight(totalWeightKg);
    const zoneObj = fulfillment === "courier" ? BoutiqueData.findZone(zoneId) : null;
    const hasItems = this.bag.length > 0;
    const dispatchFeeCents = hasItems && fulfillment === "courier" && zoneObj
      ? zoneObj.dispatchFeeCents
      : 0;
    const fragileFeeCents = hasItems && fulfillment === "courier" && hasFragile
      ? BoutiqueData.FRAGILE_CRATE_FEE_CENTS
      : 0;
    const totalCents = subtotalCents + dispatchFeeCents + fragileFeeCents;
    return {
      subtotalCents,
      subtotalFormatted: BoutiqueData.formatCents(subtotalCents),
      dispatchFeeCents,
      dispatchFeeFormatted: BoutiqueData.formatCents(dispatchFeeCents),
      fragileFeeCents,
      fragileFeeFormatted: BoutiqueData.formatCents(fragileFeeCents),
      totalCents,
      totalFormatted: BoutiqueData.formatCents(totalCents),
      totalWeightKg,
      hasFragile,
      zone: zoneObj,
    };
  }

  /**
   * Read-only validation of the current bag, live stock, version, total, and visitor details.
   * Changes no state. Used by both confirmation review and placeOrder().
   *
   * :param rawArgs: Checkout submission fields.
   * :return: {ok: true, summaryLines, bag, totals, contact} or {ok: false, reason, field, errors}.
   */
  checkOrder(rawArgs = {}) {
    const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
    const errors = {};
    const recordError = (field, message) => {
      if (!Object.hasOwn(errors, field)) {
        errors[field] = message;
      }
    };

    if (this.bag.length === 0) {
      recordError("bag", "Your bag is empty. Add at least one item before placing an order.");
    } else {
      for (const line of this.bag) {
        const item = BoutiqueData.findItem(line.itemId);
        const available = this.stock[line.itemId]?.[line.size] ?? 0;
        if (line.quantity > available) {
          recordError(
            "bag",
            available === 0
              ? `${item.name} in size ${line.size} is now out of stock.`
              : `Only ${available} left for ${item.name} in size ${line.size}.`,
          );
          break;
        }
      }
    }

    if (!Number.isInteger(args.expectedVersion) || args.expectedVersion !== this.bagVersion) {
      recordError(
        "expectedVersion",
        `Your bag changed (expected version ${args.expectedVersion}, current is ${this.bagVersion}). Review the bag again before placing the order.`,
      );
    }

    const firstName = typeof args.firstName === "string" ? args.firstName.trim() : "";
    if (!firstName) {
      recordError("firstName", "Enter a first name (1 to 60 characters).");
    } else if (firstName.length > 60) {
      recordError("firstName", "First name must be 60 characters or fewer.");
    }

    const lastName = typeof args.lastName === "string" ? args.lastName.trim() : "";
    if (!lastName) {
      recordError("lastName", "Enter a last name (1 to 60 characters).");
    } else if (lastName.length > 60) {
      recordError("lastName", "Last name must be 60 characters or fewer.");
    }

    const email = typeof args.email === "string" ? args.email.trim() : "";
    if (!email) {
      recordError("email", "Enter an email address.");
    } else if (email.length > 120) {
      recordError("email", "Email address must be 120 characters or fewer.");
    } else if (!EMAIL_RE.test(email)) {
      recordError("email", "Enter a valid email address (for example, name@example.com).");
    }

    const phone = typeof args.phone === "string" ? args.phone.trim() : "";
    const digitCount = (phone.match(/\d/g) || []).length;
    if (!phone) {
      recordError("phone", "Enter a phone number (at least 7 digits).");
    } else if (phone.length > 25) {
      recordError("phone", "Phone number must be 25 characters or fewer.");
    } else if (!PHONE_CHARS_RE.test(phone)) {
      recordError("phone", "Phone number may only use digits, spaces, +, -, (, and ).");
    } else if (digitCount < 7) {
      recordError("phone", "Phone number must include at least 7 digits.");
    }

    const fulfillment = typeof args.fulfillment === "string" ? args.fulfillment.trim() : "";
    if (fulfillment !== "pickup" && fulfillment !== "courier") {
      recordError("fulfillment", "Choose fulfillment as pickup or courier.");
    }

    const zoneId = typeof args.zone === "string" ? args.zone.trim() : "";
    const zoneObj = fulfillment === "courier" ? BoutiqueData.findZone(zoneId) : null;
    const address = typeof args.address === "string" ? args.address.trim() : "";
    if (fulfillment === "courier") {
      if (!zoneObj) {
        recordError("zone", `Select a courier zone: ${BoutiqueData.zoneIds().join(", ")}.`);
      }
      if (address.length < 5) {
        recordError("address", "Enter a courier delivery address (5 to 300 characters).");
      } else if (address.length > 300) {
        recordError("address", "Delivery address must be 300 characters or fewer.");
      }
    }

    let notes = "";
    if (args.notes !== undefined && args.notes !== null) {
      if (typeof args.notes !== "string") {
        recordError("notes", "Order notes must be plain text.");
      } else {
        notes = args.notes.trim();
        if (notes.length > 300) {
          recordError("notes", "Order notes must be 300 characters or fewer.");
        }
      }
    }

    const computed = this.computeTotals(fulfillment, zoneId);
    if (!Number.isInteger(args.expectedTotalCents)) {
      recordError("expectedTotalCents", "Include expectedTotalCents matching the current order total.");
    } else if (
      this.bag.length > 0
      && (fulfillment === "pickup" || (fulfillment === "courier" && zoneObj))
      && args.expectedTotalCents !== computed.totalCents
    ) {
      recordError(
        "expectedTotalCents",
        `Order total changed (expected ${BoutiqueData.formatCents(args.expectedTotalCents)}, current is ${computed.totalFormatted}). Recalculate before placing the order.`,
      );
    }

    const errorFields = Object.keys(errors);
    if (errorFields.length > 0) {
      return {
        ok: false,
        reason: Object.values(errors).join(" "),
        field: errorFields[0],
        errors,
      };
    }

    const bagSnapshot = this.bag.map((line) => {
      const item = BoutiqueData.findItem(line.itemId);
      const lineTotalCents = item.priceCents * line.quantity;
      return {
        itemId: item.id,
        name: item.name,
        size: line.size,
        quantity: line.quantity,
        unitPriceCents: item.priceCents,
        unitPriceFormatted: item.priceFormatted,
        lineTotalCents,
        lineTotalFormatted: BoutiqueData.formatCents(lineTotalCents),
        weightKg: item.weightKg,
        lineWeightKg: roundWeight(item.weightKg * line.quantity),
        fragile: item.fragile,
      };
    });
    const summaryLines = bagSnapshot.map(
      (line) => `${line.name} (size ${line.size}) x ${line.quantity} — ${line.lineTotalFormatted}`,
    );

    return {
      ok: true,
      summaryLines,
      bag: bagSnapshot,
      totals: {
        subtotalCents: computed.subtotalCents,
        subtotalFormatted: computed.subtotalFormatted,
        dispatchFeeCents: computed.dispatchFeeCents,
        dispatchFeeFormatted: computed.dispatchFeeFormatted,
        fragileFeeCents: computed.fragileFeeCents,
        fragileFeeFormatted: computed.fragileFeeFormatted,
        totalCents: computed.totalCents,
        totalFormatted: computed.totalFormatted,
        totalWeightKg: computed.totalWeightKg,
        hasFragile: computed.hasFragile,
      },
      contact: {
        firstName,
        lastName,
        email,
        phone,
        fulfillment,
        zone: zoneObj ? zoneObj.id : null,
        zoneLabel: zoneObj ? zoneObj.label : null,
        address: fulfillment === "courier" ? address : "",
        notes,
      },
    };
  }

  /**
   * Place a boutique order after passing checkOrder(). Decrements stock, stores full
   * internal order record, clears bag, and returns a safe summary without PII.
   *
   * :param args: Checkout arguments.
   * :return: Order receipt and updated state, or {ok: false, reason, field, errors}.
   */
  placeOrder(args = {}) {
    const check = this.checkOrder(args);
    if (!check.ok) {
      return check;
    }
    for (const line of check.bag) {
      this.stock[line.itemId][line.size] -= line.quantity;
    }
    const code = `RC-${this.nextOrderSeq}`;
    this.nextOrderSeq += 1;
    const createdDate = BoutiqueClock.today();
    const record = {
      code,
      firstName: check.contact.firstName,
      lastName: check.contact.lastName,
      status: "confirmed",
      fulfillment: check.contact.fulfillment,
      zone: check.contact.zone,
      zoneLabel: check.contact.zoneLabel,
      items: structuredClone(check.bag),
      summaryLines: [...check.summaryLines],
      ...check.totals,
      createdDate,
      email: check.contact.email,
      phone: check.contact.phone,
      address: check.contact.address,
      notes: check.contact.notes,
    };
    this.orders.set(code, record);
    const safeSummary = BoutiqueStore.toPublicOrderSummary(record);
    this.latestOrderSummary = structuredClone(safeSummary);
    this.bag = [];
    this.bagVersion += 1;
    return {
      ok: true,
      order: structuredClone(safeSummary),
      ...this.getState(),
    };
  }

  /**
   * Look up an existing boutique order by exact trimmed order code and exact trimmed
   * customer last name. Refuses near misses and omits PII from the returned order.
   *
   * :param args: Lookup query with code and lastName.
   * :return: Safe order summary or {ok: false, reason, field}.
   */
  lookUpOrder(args = {}) {
    const normCode = typeof args.code === "string" ? args.code.trim().toUpperCase() : "";
    if (!normCode || normCode.length > 20) {
      return { ok: false, reason: "Enter an order code (for example, RC-4812).", field: "code" };
    }
    const normLast = typeof args.lastName === "string" ? args.lastName.trim().toLowerCase() : "";
    if (!normLast || normLast.length > 60) {
      return { ok: false, reason: "Enter the customer's last name.", field: "lastName" };
    }
    const record = this.orders.get(normCode);
    if (!record || record.lastName.trim().toLowerCase() !== normLast) {
      return {
        ok: false,
        reason: "No matching order was found for that code and last name.",
        field: "code",
      };
    }
    return {
      ok: true,
      order: BoutiqueStore.toPublicOrderSummary(record),
    };
  }

  /**
   * Simulate another customer depleting stock in tests.
   *
   * :param itemId: Catalog item id.
   * :param size: Size key.
   * :param quantity: Units to reserve.
   */
  reserveStockForTest(itemId, size, quantity) {
    const current = this.stock[itemId]?.[size];
    if (typeof current !== "number" || current < quantity) {
      throw new Error(`Insufficient stock for test reservation: ${itemId} (${size}).`);
    }
    this.stock[itemId][size] = current - quantity;
  }

  /**
   * Read the full internal order record in tests to verify storage parity and PII isolation.
   *
   * :param code: Order code.
   * :return: Full internal order clone or null.
   */
  getOrderRecordForTest(code) {
    const record = this.orders.get(String(code).trim().toUpperCase());
    return record ? structuredClone(record) : null;
  }
}
