import { CourierData } from "./site-data.js";

/**
 * UTC calendar clock helpers for Samarkand Express Courier.
 *
 * Pinning `CourierClock.fixedToday = "YYYY-MM-DD"` keeps all tests deterministic
 * regardless of wall-clock date or timezone.
 */
export class CourierClock {
  /** Optional pinned "YYYY-MM-DD" date for deterministic testing, or null. */
  static fixedToday = null;

  /**
   * Return today's date as "YYYY-MM-DD".
   *
   * :return: Pinned date if set, otherwise local calendar date in ISO format.
   */
  static today() {
    if (CourierClock.fixedToday) return CourierClock.fixedToday;
    const now = new Date();
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
      .toISOString()
      .slice(0, 10);
  }

  /**
   * Validate that a value is a real calendar date in "YYYY-MM-DD" format.
   *
   * :param iso: Candidate date value.
   * :return: True only for real calendar dates.
   */
  static isDate(iso) {
    if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
    return CourierClock.addDays(iso, 0) === iso;
  }

  /**
   * Parse a "YYYY-MM-DD" string to a Date at midnight UTC.
   *
   * :param iso: ISO date string.
   * :return: UTC Date instance.
   */
  static toDate(iso) {
    const [year, month, day] = iso.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day));
  }

  /**
   * Shift an ISO date by whole calendar days in UTC.
   *
   * :param iso: Starting "YYYY-MM-DD" date.
   * :param days: Whole days to add (negative allowed).
   * :return: Shifted "YYYY-MM-DD" string.
   */
  static addDays(iso, days) {
    const date = CourierClock.toDate(iso);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  /**
   * Compute whole calendar days from `fromIso` to `toIso`.
   *
   * :param fromIso: Start "YYYY-MM-DD" date.
   * :param toIso: End "YYYY-MM-DD" date.
   * :return: Signed day count (negative if `toIso` precedes `fromIso`).
   */
  static daysBetween(fromIso, toIso) {
    return Math.round((CourierClock.toDate(toIso) - CourierClock.toDate(fromIso)) / 86400000);
  }

  /**
   * Check whether a valid "YYYY-MM-DD" date falls on Saturday (6) or Sunday (0).
   *
   * :param iso: Valid "YYYY-MM-DD" date.
   * :return: True on Saturday or Sunday.
   */
  static isWeekend(iso) {
    const day = CourierClock.toDate(iso).getUTCDay();
    return day === 0 || day === 6;
  }

  /**
   * Format an ISO date for human reading, e.g. "Wed, Nov 11, 2026".
   *
   * :param iso: Valid "YYYY-MM-DD" date.
   * :return: Formatted date string.
   */
  static format(iso) {
    return CourierClock.toDate(iso).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });
  }
}

/**
 * In-memory courier quote, scheduling, lookup, and cancellation store.
 *
 * Shared identically by the manual page, local website_* actions, and the
 * partner ScheduleWindow bridge.
 */
export class CourierStore {
  /** Dispatch phone line shown when online cancellation window has passed. */
  static DISPATCH_PHONE = "+998 66 235 01 40";

  /**
   * Initialize the store with seeded demo shipments anchored to CourierClock.today().
   */
  constructor() {
    this.shipments = [];
    const today = CourierClock.today();
    for (const seed of CourierData.SEEDED_SHIPMENTS) {
      const date = CourierClock.addDays(today, seed.dateOffset);
      const zone = CourierData.findZone(seed.zone);
      const tier = CourierData.findTier(seed.serviceTier);
      const weightTenths = Math.round(Number(seed.weightKg) * 10);
      const quote = CourierStore.calculateQuote({
        zone,
        tier,
        date,
        weightTenths,
        fragile: seed.fragile,
      });
      this.shipments.push({
        code: seed.code,
        status: seed.status,
        zone: zone.id,
        serviceTier: tier.id,
        date,
        timeWindow: seed.timeWindow,
        weightKg: weightTenths / 10,
        weightTenths,
        fragile: Boolean(seed.fragile),
        feeCents: quote.feeCents,
        feeFormatted: quote.feeFormatted,
        senderFirstName: seed.senderFirstName,
        senderLastName: seed.senderLastName,
        senderPhone: "",
        pickupAddress: "",
        recipientName: "",
        recipientAddress: "",
        notes: "",
        cancelFeeCents: seed.status === "cancelled" ? 0 : null,
        refundCents: seed.status === "cancelled" ? quote.feeCents : null,
      });
    }
  }

  /**
   * Build the public non-page-specific courier state shared with both the local
   * assistant and partner sites via the action bridge.
   *
   * :return: Public catalog, dates, time windows, and policy limits.
   */
  static publicSiteState() {
    const today = CourierClock.today();
    const lastBookable = CourierClock.addDays(today, CourierData.MAX_BOOK_AHEAD_DAYS);
    const nextDays = [];
    for (let offset = 0; offset <= CourierData.MAX_BOOK_AHEAD_DAYS; offset += 1) {
      const date = CourierClock.addDays(today, offset);
      nextDays.push({
        date,
        display: CourierClock.format(date),
        isWeekend: CourierClock.isWeekend(date),
      });
    }
    return {
      today: {
        date: today,
        display: CourierClock.format(today),
      },
      bookable: {
        first: today,
        firstDisplay: CourierClock.format(today),
        last: lastBookable,
        lastDisplay: CourierClock.format(lastBookable),
      },
      nextDays,
      zones: CourierData.ZONES.map((z) => ({
        id: z.id,
        name: z.name,
        baseCents: z.baseCents,
        baseFee: CourierData.money(z.baseCents),
        perKgOver2Cents: z.perKgOver2Cents,
        perKgOver2Fee: CourierData.money(z.perKgOver2Cents),
        summary: z.summary,
      })),
      serviceTiers: CourierData.SERVICE_TIERS.map((t) => ({
        id: t.id,
        name: t.name,
        expressFeeCents: t.expressFeeCents,
        expressFee: CourierData.money(t.expressFeeCents),
        description: t.description,
      })),
      timeWindows: CourierData.TIME_WINDOWS.slice(),
      limits: {
        minWeightKg: CourierData.MIN_WEIGHT_KG,
        maxWeightKg: CourierData.MAX_WEIGHT_KG,
        includedKg: CourierData.INCLUDED_KG,
        weekendFeeCents: CourierData.WEEKEND_FEE_CENTS,
        weekendFee: CourierData.money(CourierData.WEEKEND_FEE_CENTS),
        fragileFeeCents: CourierData.FRAGILE_FEE_CENTS,
        fragileFee: CourierData.money(CourierData.FRAGILE_FEE_CENTS),
        sameDayCancelFeeCents: CourierData.SAME_DAY_CANCEL_FEE_CENTS,
        sameDayCancelFee: CourierData.money(CourierData.SAME_DAY_CANCEL_FEE_CENTS),
        maxBookAheadDays: CourierData.MAX_BOOK_AHEAD_DAYS,
        maxSlotsPerWindow: CourierData.MAX_SLOTS_PER_WINDOW,
      },
    };
  }

  /**
   * Compute deterministic fee cents and itemized breakdown for validated inputs.
   *
   * :param params: Validated { zone, tier, date, weightTenths, fragile }.
   * :return: Fee details and breakdown lines.
   */
  static calculateQuote({ zone, tier, date, weightTenths, fragile }) {
    const extraKg = weightTenths <= 20 ? 0 : Math.ceil((weightTenths - 20) / 10);
    const isWeekend = CourierClock.isWeekend(date);
    const weightFeeCents = extraKg * zone.perKgOver2Cents;
    const weekendFeeCents = isWeekend ? CourierData.WEEKEND_FEE_CENTS : 0;
    const fragileFeeCents = fragile ? CourierData.FRAGILE_FEE_CENTS : 0;
    const feeCents =
      zone.baseCents +
      weightFeeCents +
      tier.expressFeeCents +
      weekendFeeCents +
      fragileFeeCents;
    const breakdown = [
      { label: `${zone.name} base (up to 2.0 kg)`, amountCents: zone.baseCents, amount: CourierData.money(zone.baseCents) },
    ];
    if (extraKg > 0) {
      breakdown.push({
        label: `Extra weight (${extraKg} kg over 2.0 kg × ${CourierData.money(zone.perKgOver2Cents)})`,
        amountCents: weightFeeCents,
        amount: CourierData.money(weightFeeCents),
      });
    }
    if (tier.expressFeeCents > 0) {
      breakdown.push({
        label: tier.name,
        amountCents: tier.expressFeeCents,
        amount: CourierData.money(tier.expressFeeCents),
      });
    }
    if (weekendFeeCents > 0) {
      breakdown.push({
        label: "Weekend pickup surcharge (Sat/Sun)",
        amountCents: weekendFeeCents,
        amount: CourierData.money(weekendFeeCents),
      });
    }
    if (fragileFeeCents > 0) {
      breakdown.push({
        label: "Fragile parcel handling",
        amountCents: fragileFeeCents,
        amount: CourierData.money(fragileFeeCents),
      });
    }
    return {
      zone: zone.id,
      zoneName: zone.name,
      serviceTier: tier.id,
      serviceTierName: tier.name,
      date,
      dateDisplay: CourierClock.format(date),
      isWeekend,
      weightKg: weightTenths / 10,
      weightTenths,
      extraKg,
      fragile: Boolean(fragile),
      baseCents: zone.baseCents,
      weightFeeCents,
      expressFeeCents: tier.expressFeeCents,
      weekendFeeCents,
      fragileFeeCents,
      feeCents,
      feeFormatted: CourierData.money(feeCents),
      breakdown,
      cancelPolicy: CourierStore.cancelPolicyText(date, feeCents),
    };
  }

  /**
   * Describe the cancellation policy for a pickup scheduled on `date` with `feeCents`.
   *
   * :param date: Scheduled pickup "YYYY-MM-DD" date.
   * :param feeCents: Total shipment fee in cents.
   * :return: Plain-language cancellation policy summary.
   */
  static cancelPolicyText(date, feeCents) {
    const sameDayFee = Math.min(CourierData.SAME_DAY_CANCEL_FEE_CENTS, feeCents);
    const sameDayRefund = feeCents - sameDayFee;
    if (date === CourierClock.today()) {
      return `Same-day pickup: cancelling online today carries a ${CourierData.money(sameDayFee)} fee (${CourierData.money(sameDayRefund)} refund).`;
    }
    return `Free cancellation ($0.00 fee, full ${CourierData.money(feeCents)} refund) before ${CourierClock.format(date)}; ${CourierData.money(sameDayFee)} fee on pickup day.`;
  }

  /**
   * Count active scheduled pickups in a given date and time window.
   *
   * :param date: Pickup "YYYY-MM-DD" date.
   * :param timeWindow: Pickup time window string.
   * :return: Number of active scheduled shipments in that slot.
   */
  slotsUsed(date, timeWindow) {
    let count = 0;
    for (const shipment of this.shipments) {
      if (shipment.status === "scheduled" && shipment.date === date && shipment.timeWindow === timeWindow) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Return remaining available pickup slots for a given date and time window.
   *
   * :param date: Pickup "YYYY-MM-DD" date.
   * :param timeWindow: Pickup time window string.
   * :return: Remaining capacity (0 to MAX_SLOTS_PER_WINDOW).
   */
  slotsRemaining(date, timeWindow) {
    return Math.max(0, CourierData.MAX_SLOTS_PER_WINDOW - this.slotsUsed(date, timeWindow));
  }

  /**
   * Validate a delivery request (zone, serviceTier, date, optional/required timeWindow,
   * weightKg, fragile, and optional/required expectedFeeCents).
   *
   * :param request: Delivery request fields.
   * :param options: Validation flags ({ requireTimeWindow, requireExpectedFee, checkCapacity }).
   * :return: Validation outcome with `errors`, `quote`, and normalized request fields.
   */
  validateRequest(request, { requireTimeWindow = true, requireExpectedFee = false, checkCapacity = true } = {}) {
    const given = request || {};
    const errors = {};
    const zone = CourierData.findZone(given.zone);
    if (!zone) {
      errors.zone = "Choose a valid Samarkand delivery zone.";
    }
    const tier = CourierData.findTier(given.serviceTier);
    if (!tier) {
      errors.serviceTier = "Choose a service tier: standard or express.";
    }
    const today = CourierClock.today();
    const date = typeof given.date === "string" ? given.date.trim() : "";
    if (!CourierClock.isDate(date)) {
      errors.date = "Choose a valid pickup date (YYYY-MM-DD).";
    } else if (date < today) {
      errors.date = "That pickup date has passed. Choose today or up to 14 days ahead.";
    } else if (CourierClock.daysBetween(today, date) > CourierData.MAX_BOOK_AHEAD_DAYS) {
      errors.date = `You can schedule pickups up to ${CourierData.MAX_BOOK_AHEAD_DAYS} days ahead.`;
    }
    const hasWindow = given.timeWindow !== undefined && given.timeWindow !== null && String(given.timeWindow).trim() !== "";
    const timeWindow = hasWindow ? String(given.timeWindow).trim() : "";
    if (requireTimeWindow && !hasWindow) {
      errors.timeWindow = "Choose a pickup time window.";
    } else if (hasWindow && !CourierData.TIME_WINDOWS.includes(timeWindow)) {
      errors.timeWindow = `Choose one of the pickup windows: ${CourierData.TIME_WINDOWS.join(", ")}.`;
    }
    const rawWeight =
      typeof given.weightKg === "number"
        ? given.weightKg
        : typeof given.weightKg === "string" && given.weightKg.trim() !== ""
          ? Number(given.weightKg)
          : NaN;
    const weightTenths = Number.isFinite(rawWeight) ? Math.round(rawWeight * 10) : NaN;
    if (
      !Number.isFinite(rawWeight) ||
      rawWeight < CourierData.MIN_WEIGHT_KG ||
      rawWeight > CourierData.MAX_WEIGHT_KG ||
      weightTenths < 1 ||
      weightTenths > 300
    ) {
      errors.weightKg = `Parcel weight must be between ${CourierData.MIN_WEIGHT_KG} kg and ${CourierData.MAX_WEIGHT_KG.toFixed(1)} kg.`;
    }
    if (given.fragile !== undefined && typeof given.fragile !== "boolean") {
      errors.fragile = "Specify whether the parcel is fragile (true or false).";
    }
    const fragile = Boolean(given.fragile);
    if (given.parcelSummary !== undefined && given.parcelSummary !== null) {
      if (typeof given.parcelSummary !== "string" || given.parcelSummary.trim().length > 100) {
        errors.parcelSummary = "Keep parcel summary to 100 characters.";
      }
    }
    if (checkCapacity && hasWindow && !errors.date && !errors.timeWindow) {
      if (this.slotsRemaining(date, timeWindow) <= 0) {
        errors.timeWindow = `No pickup slots remain in the ${timeWindow} window on ${CourierClock.format(date)}. Choose another window or date.`;
      }
    }
    let quote = null;
    if (!errors.zone && !errors.serviceTier && !errors.date && !errors.weightKg && !errors.fragile) {
      quote = CourierStore.calculateQuote({ zone, tier, date, weightTenths, fragile });
      if (hasWindow && !errors.timeWindow) {
        quote.timeWindow = timeWindow;
        quote.slotsRemaining = this.slotsRemaining(date, timeWindow);
      }
      if (requireExpectedFee || given.expectedFeeCents !== undefined) {
        if (!Number.isInteger(given.expectedFeeCents) || given.expectedFeeCents !== quote.feeCents) {
          errors.expectedFeeCents = `The quoted fee is ${quote.feeFormatted} (${quote.feeCents} cents), which does not match expectedFeeCents. Request a fresh quote first.`;
        }
      }
    }
    return { errors, quote, zone, tier, date, timeWindow, weightTenths, fragile };
  }

  /**
   * Check whether a scheduling request would be accepted by the site's rules.
   * Used by `ScheduleWindow.start` before opening a confirmation window.
   *
   * :param request: Request object (zone, serviceTier, date, timeWindow, weightKg, fragile, optional expectedFeeCents).
   * :return: Refusal message string, or "" when valid.
   */
  problem(request) {
    const check = this.validateRequest(request, {
      requireTimeWindow: true,
      requireExpectedFee: request?.expectedFeeCents !== undefined,
      checkCapacity: true,
    });
    return Object.values(check.errors).join(" ");
  }

  /**
   * Price a courier delivery without mutating state.
   *
   * :param args: { zone, serviceTier, date, timeWindow?, weightKg, fragile? }.
   * :return: Itemized quote and slot counts, or { ok: false, reason, field, errors }.
   */
  quoteDelivery(args) {
    const hasWindow = args?.timeWindow !== undefined && args?.timeWindow !== null && String(args.timeWindow).trim() !== "";
    const check = this.validateRequest(args, {
      requireTimeWindow: false,
      requireExpectedFee: false,
      checkCapacity: hasWindow,
    });
    if (Object.keys(check.errors).length > 0) {
      return CourierStore.refusal(check.errors);
    }
    const windows = CourierData.TIME_WINDOWS.map((win) => ({
      timeWindow: win,
      slotsRemaining: this.slotsRemaining(check.date, win),
    }));
    return {
      ok: true,
      ...check.quote,
      timeWindow: hasWindow ? check.timeWindow : null,
      slotsRemaining: hasWindow ? this.slotsRemaining(check.date, check.timeWindow) : null,
      windows,
    };
  }

  /**
   * Trim and normalize visitor contact & address details.
   *
   * :param details: Raw details object.
   * :return: Cleaned details with empty strings for missing values.
   */
  static cleanDetails(details) {
    const given = details || {};
    const text = (v) => (typeof v === "string" ? v.trim() : "");
    return {
      senderFirstName: text(given.senderFirstName),
      senderLastName: text(given.senderLastName),
      senderPhone: text(given.senderPhone),
      pickupAddress: text(given.pickupAddress),
      recipientName: text(given.recipientName),
      recipientAddress: text(given.recipientAddress),
      notes: text(given.notes),
    };
  }

  /**
   * Validate trimmed sender and recipient details.
   *
   * :param clean: Cleaned details from cleanDetails().
   * :return: Errors keyed by field name.
   */
  static contactDetailErrors(clean) {
    const errors = {};
    if (!clean.senderFirstName) {
      errors.senderFirstName = "Enter the sender's first name.";
    } else if (clean.senderFirstName.length > 60) {
      errors.senderFirstName = "Keep the sender's first name to 60 characters.";
    }
    if (!clean.senderLastName) {
      errors.senderLastName = "Enter the sender's last name.";
    } else if (clean.senderLastName.length > 60) {
      errors.senderLastName = "Keep the sender's last name to 60 characters.";
    }
    if (!/^[\d\s()+.-]+$/.test(clean.senderPhone) || clean.senderPhone.replace(/\D/g, "").length < 7) {
      errors.senderPhone = "Enter a sender phone number with at least 7 digits.";
    } else if (clean.senderPhone.length > 25) {
      errors.senderPhone = "Keep the sender phone number to 25 characters.";
    }
    if (!clean.pickupAddress) {
      errors.pickupAddress = "Enter the pickup street address in Samarkand.";
    } else if (clean.pickupAddress.length > 160) {
      errors.pickupAddress = "Keep the pickup address to 160 characters.";
    }
    if (!clean.recipientName) {
      errors.recipientName = "Enter the recipient's name.";
    } else if (clean.recipientName.length > 80) {
      errors.recipientName = "Keep the recipient's name to 80 characters.";
    }
    if (!clean.recipientAddress) {
      errors.recipientAddress = "Enter the delivery street address in Samarkand.";
    } else if (clean.recipientAddress.length > 160) {
      errors.recipientAddress = "Keep the delivery address to 160 characters.";
    }
    if (clean.notes.length > 300) {
      errors.notes = "Keep delivery notes to 300 characters.";
    }
    return errors;
  }

  /**
   * Validate both the delivery request (under `errors.request`) and visitor details
   * (by field name). Shared by `ScheduleWindow.submit` and form checks.
   *
   * :param request: Request object.
   * :param details: Sender/recipient details object.
   * :return: Errors map keyed by field name (empty when valid).
   */
  detailErrors(request, details) {
    const errors = {};
    const reqProblem = this.problem(request);
    if (reqProblem) {
      errors.request = reqProblem;
    }
    const clean = CourierStore.cleanDetails(details);
    Object.assign(errors, CourierStore.contactDetailErrors(clean));
    return errors;
  }

  /**
   * Read-only validation of a full scheduling call (including expectedFeeCents and
   * sender/recipient details) without mutating state.
   *
   * :param args: Combined request and detail fields plus expectedFeeCents.
   * :return: { ok: true, quote, details, summary, cancelPolicy } or { ok: false, reason, field, errors }.
   */
  checkSchedule(args) {
    const reqCheck = this.validateRequest(args, {
      requireTimeWindow: true,
      requireExpectedFee: true,
      checkCapacity: true,
    });
    const clean = CourierStore.cleanDetails(args);
    const detailErrs = CourierStore.contactDetailErrors(clean);
    const errors = Object.assign({}, reqCheck.errors, detailErrs);
    if (Object.keys(errors).length > 0) {
      return CourierStore.refusal(errors);
    }
    return {
      ok: true,
      quote: reqCheck.quote,
      details: clean,
      summary: this.summaryLines({ ...args, ...reqCheck.quote }),
      cancelPolicy: reqCheck.quote.cancelPolicy,
    };
  }

  /**
   * Schedule a courier pickup after passing `checkSchedule`, storing the shipment and
   * returning a PII-free receipt.
   *
   * :param args: Combined request, expectedFeeCents, and sender/recipient details.
   * :return: { ok: true, shipment, cancelPolicy, note } or { ok: false, reason, field, errors }.
   */
  scheduleDelivery(args) {
    const check = this.checkSchedule(args);
    if (!check.ok) {
      return check;
    }
    const code = this.newCode();
    const record = {
      code,
      status: "scheduled",
      zone: check.quote.zone,
      serviceTier: check.quote.serviceTier,
      date: check.quote.date,
      timeWindow: check.quote.timeWindow,
      weightKg: check.quote.weightKg,
      weightTenths: check.quote.weightTenths,
      fragile: check.quote.fragile,
      feeCents: check.quote.feeCents,
      feeFormatted: check.quote.feeFormatted,
      senderFirstName: check.details.senderFirstName,
      senderLastName: check.details.senderLastName,
      senderPhone: check.details.senderPhone,
      pickupAddress: check.details.pickupAddress,
      recipientName: check.details.recipientName,
      recipientAddress: check.details.recipientAddress,
      notes: check.details.notes,
      cancelFeeCents: null,
      refundCents: null,
    };
    this.shipments.push(record);
    return {
      ok: true,
      shipment: CourierStore.publicShipment(record),
      cancelPolicy: check.cancelPolicy,
      note: `Pickup scheduled with tracking code ${code}. ${check.cancelPolicy}`,
    };
  }

  /**
   * Build plain-text summary lines describing a delivery request and its fee breakdown,
   * used identically by `#dispatch-form` and `bridge/schedule-window.js`.
   *
   * :param request: Request fields (zone, serviceTier, date, timeWindow, weightKg, fragile, optional parcelSummary).
   * :return: Array of readable summary lines.
   */
  summaryLines(request) {
    const check = this.validateRequest(request, {
      requireTimeWindow: true,
      requireExpectedFee: false,
      checkCapacity: false,
    });
    if (!check.quote) {
      const msg = Object.values(check.errors).join(" ");
      return msg ? [msg] : ["Enter valid delivery details to preview your fee."];
    }
    const q = check.quote;
    const parts = q.breakdown.map((b) => `${b.label}: ${b.amount}`);
    const lines = [
      `Zone: ${q.zoneName}`,
      `Service tier: ${q.serviceTierName}`,
      `Pickup: ${q.dateDisplay}, ${check.timeWindow}`,
      `Parcel: ${q.weightKg.toFixed(1)} kg · ${q.fragile ? "Fragile handling" : "Standard handling"}`,
    ];
    if (request?.parcelSummary && String(request.parcelSummary).trim()) {
      lines.push(`Parcel summary: ${String(request.parcelSummary).trim()}`);
    }
    lines.push(`Total fee: ${q.feeFormatted} (${parts.join("; ")})`);
    lines.push(`Cancellation policy: ${q.cancelPolicy}`);
    return lines;
  }

  /**
   * Submit a pickup from `#dispatch-form` or `bridge/schedule-window.js` using shared rules.
   *
   * :param request: Delivery request fields (including expectedFeeCents when pinned).
   * :param details: Visitor-entered sender and recipient fields.
   * :return: Confirmation receipt `{ ok: true, code, status, ... }` or refusal.
   */
  submit(request, details) {
    const check = this.validateRequest(request, {
      requireTimeWindow: true,
      requireExpectedFee: false,
      checkCapacity: false,
    });
    const expectedFeeCents =
      request?.expectedFeeCents !== undefined
        ? request.expectedFeeCents
        : check.quote
          ? check.quote.feeCents
          : -1;
    const res = this.scheduleDelivery({
      ...request,
      ...details,
      expectedFeeCents,
    });
    if (!res.ok) {
      return res;
    }
    const s = res.shipment;
    return {
      ok: true,
      code: s.code,
      reference: s.code,
      status: s.status,
      zone: s.zone,
      zoneName: s.zoneName,
      serviceTier: s.serviceTier,
      serviceTierName: s.serviceTierName,
      date: s.date,
      dateDisplay: s.dateDisplay,
      timeWindow: s.timeWindow,
      weightKg: s.weightKg,
      fragile: s.fragile,
      feeCents: s.feeCents,
      feeFormatted: s.feeFormatted,
      cancelPolicy: res.cancelPolicy,
      summary: this.summaryLines(request),
      shipment: s,
      note: res.note,
    };
  }

  /**
   * Look up a shipment by exact tracking code and sender last name (case-insensitive, trimmed).
   * Omits phone, pickup/delivery addresses, and notes. Dynamically calculates same-day vs
   * prior-day cancellation fees from `CourierClock.today()`.
   *
   * :param args: { code, lastName }.
   * :return: Public shipment view and cancellation terms, or { ok: false, reason, field, errors }.
   */
  lookUpShipment({ code, lastName } = {}) {
    const wantedCode = typeof code === "string" ? code.trim().toUpperCase() : "";
    const wantedName = typeof lastName === "string" ? lastName.trim().toLowerCase() : "";
    const errors = {};
    if (!wantedCode) errors.code = "Enter your tracking code.";
    if (!wantedName) errors.lastName = "Enter the sender's last name.";
    if (Object.keys(errors).length > 0) {
      return CourierStore.refusal(errors);
    }
    const record = this._findRecord(wantedCode, wantedName);
    if (!record) {
      return CourierStore.refusal({
        code: "We couldn't find a shipment matching that tracking code and sender last name.",
      });
    }
    const shipment = CourierStore.publicShipment(record);
    const today = CourierClock.today();
    if (record.status === "cancelled") {
      const feeCents = record.cancelFeeCents ?? 0;
      const refundCents = record.refundCents ?? record.feeCents;
      return {
        ok: true,
        shipment,
        cancellable: false,
        cancellation: null,
        note: `This shipment is already cancelled. Cancellation fee: ${CourierData.money(feeCents)}; refund: ${CourierData.money(refundCents)}.`,
      };
    }
    if (record.date < today) {
      return {
        ok: true,
        shipment,
        cancellable: false,
        cancellation: null,
        note: `The pickup date for this shipment has passed, so it cannot be cancelled online. Call dispatch on ${CourierStore.DISPATCH_PHONE}.`,
      };
    }
    const cancellation = CourierStore.cancellationTerms(record, today);
    return {
      ok: true,
      shipment,
      cancellable: true,
      cancellation,
      note: `Refund if cancelled today: ${cancellation.refundFormatted} (${cancellation.cancelFeeFormatted} fee; ${cancellation.rule})`,
    };
  }

  /**
   * Read-only verification before cancelling a shipment, ensuring `expectedRefundCents`
   * matches today's dynamically computed refund.
   *
   * :param args: { code, lastName, expectedRefundCents }.
   * :return: { ok: true, shipment, cancellation, note } or { ok: false, reason, field, errors }.
   */
  checkCancel({ code, lastName, expectedRefundCents } = {}) {
    const found = this.lookUpShipment({ code, lastName });
    if (!found.ok) {
      return found;
    }
    if (found.shipment.status === "cancelled") {
      return CourierStore.refusal({ code: "This shipment is already cancelled." });
    }
    if (!found.cancellable || !found.cancellation) {
      return CourierStore.refusal({ code: found.note });
    }
    if (!Number.isInteger(expectedRefundCents) || expectedRefundCents !== found.cancellation.refundCents) {
      return CourierStore.refusal({
        expectedRefundCents: `Today's refund amount is ${found.cancellation.refundFormatted} (${found.cancellation.refundCents} cents) after a ${found.cancellation.cancelFeeFormatted} cancellation fee. Look up the shipment again before cancelling.`,
      });
    }
    return found;
  }

  /**
   * Cancel a scheduled shipment after passing `checkCancel`, freeing its pickup slot.
   *
   * :param args: { code, lastName, expectedRefundCents }.
   * :return: Cancellation receipt or { ok: false, reason, field, errors }.
   */
  cancelShipment(args = {}) {
    const check = this.checkCancel(args);
    if (!check.ok) {
      return check;
    }
    const wantedCode = String(args.code).trim().toUpperCase();
    const wantedName = String(args.lastName).trim().toLowerCase();
    const record = this._findRecord(wantedCode, wantedName);
    record.status = "cancelled";
    record.cancelFeeCents = check.cancellation.cancelFeeCents;
    record.refundCents = check.cancellation.refundCents;
    const shipment = CourierStore.publicShipment(record);
    return {
      ok: true,
      shipment,
      cancelFeeCents: check.cancellation.cancelFeeCents,
      cancelFeeFormatted: check.cancellation.cancelFeeFormatted,
      refundCents: check.cancellation.refundCents,
      refundFormatted: check.cancellation.refundFormatted,
      note: `Cancelled ${shipment.code}. Refund: ${check.cancellation.refundFormatted} (cancellation fee: ${check.cancellation.cancelFeeFormatted}).`,
    };
  }

  /**
   * Compute same-day or prior-day cancellation fee and refund for an active shipment.
   *
   * :param record: Shipment record.
   * :param today: Current ISO date.
   * :return: Cancellation terms including integer cents and formatted strings.
   */
  static cancellationTerms(record, today) {
    const isSameDay = record.date === today;
    const cancelFeeCents = isSameDay ? Math.min(CourierData.SAME_DAY_CANCEL_FEE_CENTS, record.feeCents) : 0;
    const refundCents = record.feeCents - cancelFeeCents;
    const rule = isSameDay
      ? "Same-day cancellation: $5.00 fee (capped at shipment fee)."
      : "Cancelled before pickup day: free ($0.00 fee, full refund).";
    return {
      cancelFeeCents,
      cancelFeeFormatted: CourierData.money(cancelFeeCents),
      refundCents,
      refundFormatted: CourierData.money(refundCents),
      rule,
    };
  }

  /**
   * Return a PII-free public view of a stored shipment (omits phone, addresses, and notes).
   *
   * :param record: Internal shipment record.
   * :return: Sanitized public shipment object.
   */
  static publicShipment(record) {
    const zone = CourierData.findZone(record.zone);
    const tier = CourierData.findTier(record.serviceTier);
    return {
      code: record.code,
      status: record.status,
      senderName: `${record.senderFirstName} ${record.senderLastName}`,
      zone: record.zone,
      zoneName: zone ? zone.name : record.zone,
      serviceTier: record.serviceTier,
      serviceTierName: tier ? tier.name : record.serviceTier,
      date: record.date,
      dateDisplay: CourierClock.format(record.date),
      timeWindow: record.timeWindow,
      weightKg: record.weightKg,
      fragile: record.fragile,
      feeCents: record.feeCents,
      feeFormatted: record.feeFormatted,
    };
  }

  /**
   * Find a stored shipment by exact normalized code and sender last name.
   *
   * :param wantedCode: Uppercase trimmed tracking code.
   * :param wantedName: Lowercase trimmed sender last name.
   * :return: Matching internal record or null.
   */
  _findRecord(wantedCode, wantedName) {
    for (const shipment of this.shipments) {
      if (
        shipment.code === wantedCode &&
        shipment.senderLastName.trim().toLowerCase() === wantedName
      ) {
        return shipment;
      }
    }
    return null;
  }

  /**
   * Generate a unique "SM-XXXX" tracking code avoiding confusing characters (0, O, 1, I).
   *
   * :return: Unique tracking code string.
   */
  newCode() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "SM-";
    while (code.length < 7) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    for (const existing of this.shipments) {
      if (existing.code === code) return this.newCode();
    }
    return code;
  }

  /**
   * Convert a field errors map into a standardized refusal object.
   *
   * :param errors: Errors map keyed by field name.
   * :return: Standardized `{ ok: false, reason, field, errors }` refusal.
   */
  static refusal(errors) {
    const copy = Object.assign({}, errors);
    return {
      ok: false,
      reason: Object.values(copy).join(" "),
      field: Object.keys(copy)[0],
      errors: copy,
    };
  }
}
