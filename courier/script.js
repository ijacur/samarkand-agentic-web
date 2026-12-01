import { CourierData } from "./js/site-data.js";
import { CourierClock, CourierStore } from "./js/site-store.js";

/**
 * Extract public page facts and anchor hrefs from a live or parsed index.html document.
 *
 * :param doc: Document or StubDocument.
 * :return: Map of fact topic to `{ text, links }`.
 */
export function factsIn(doc) {
  return CourierData.factsIn(doc);
}

/**
 * Connects index.html forms and buttons to `CourierStore`, while exposing
 * side-effect-controlled operations to `site-actions.js` and `site.js`.
 */
export class CourierPage {
  static DISPATCH_ERROR_FIELDS = [
    "zone",
    "serviceTier",
    "date",
    "timeWindow",
    "weightKg",
    "expectedFeeCents",
    "senderFirstName",
    "senderLastName",
    "senderPhone",
    "pickupAddress",
    "recipientName",
    "recipientAddress",
    "notes",
  ];

  static LOOKUP_ERROR_FIELDS = ["code", "lastName"];

  /**
   * Create the page controller bound to a document and store.
   *
   * :param doc: Live Document or StubDocument.
   * :param store: CourierStore instance.
   */
  constructor(doc, store) {
    this.doc = doc;
    this.store = store;
    this.lastQuote = null;
    this.confirmedCode = null;
    this.managed = null;
    this.managedRefundCents = null;
  }

  /**
   * Populate zone cards, form options, date limits, and attach UI event listeners.
   */
  start() {
    this.renderZones();
    this.initForms();
    this.byId("quote-form").addEventListener("submit", this.handleQuoteSubmit.bind(this));
    this.byId("dispatch-form").addEventListener("change", this.updateDispatchPreview.bind(this));
    this.byId("dispatch-form").addEventListener("submit", this.handleDispatchSubmit.bind(this));
    this.byId("lookup-form").addEventListener("submit", this.handleLookupSubmit.bind(this));
    this.byId("cancel-shipment-btn").addEventListener("click", this.handleCancelClick.bind(this));
    this.updateDispatchPreview();
  }

  /**
   * Render delivery zone cards using createElement + textContent (Trusted Types safe).
   */
  renderZones() {
    const list = this.byId("zones-list");
    const cards = [];
    for (const zone of CourierData.ZONES) {
      const card = this.element("article", "", "zone-card");
      card.append(
        this.element("h3", zone.name),
        this.element(
          "p",
          `Base (up to 2.0 kg): ${CourierData.money(zone.baseCents)} · +${CourierData.money(zone.perKgOver2Cents)}/kg over 2 kg`,
          "zone-price",
        ),
        this.element("p", zone.summary),
      );
      cards.push(card);
    }
    list.replaceChildren(...cards);
  }

  /**
   * Populate select options, date bounds, and default values for calculator and dispatch forms.
   */
  initForms() {
    const today = CourierClock.today();
    const maxDate = CourierClock.addDays(today, CourierData.MAX_BOOK_AHEAD_DAYS);

    for (const prefix of ["quote", "dispatch"]) {
      const zoneSel = this.byId(`${prefix}-zone`);
      const tierSel = this.byId(`${prefix}-tier`);
      const winSel = this.byId(`${prefix}-window`);
      const dateEl = this.byId(`${prefix}-date`);
      const weightEl = this.byId(`${prefix}-weight`);
      const fragileEl = this.byId(`${prefix}-fragile`);

      const zoneOpts = CourierData.ZONES.map((z, idx) => new Option(z.name, z.id, idx === 0, idx === 0));
      zoneSel.replaceChildren(...zoneOpts);
      if (!zoneSel.value) zoneSel.value = CourierData.ZONES[0].id;
      zoneSel.defaultValue = CourierData.ZONES[0].id;

      const tierOpts = CourierData.SERVICE_TIERS.map((t, idx) => {
        const label = t.expressFeeCents > 0 ? `${t.name} (+${CourierData.money(t.expressFeeCents)})` : t.name;
        return new Option(label, t.id, idx === 0, idx === 0);
      });
      tierSel.replaceChildren(...tierOpts);
      if (!tierSel.value) tierSel.value = CourierData.SERVICE_TIERS[0].id;
      tierSel.defaultValue = CourierData.SERVICE_TIERS[0].id;

      if (prefix === "quote") {
        const winOpts = [
          new Option("All pickup windows", "", true, true),
          ...CourierData.TIME_WINDOWS.map((w) => new Option(w, w)),
        ];
        winSel.replaceChildren(...winOpts);
        if (winSel.value === undefined) winSel.value = "";
        winSel.defaultValue = "";
      } else {
        const winOpts = CourierData.TIME_WINDOWS.map((w, idx) => new Option(w, w, idx === 0, idx === 0));
        winSel.replaceChildren(...winOpts);
        if (!winSel.value) winSel.value = CourierData.TIME_WINDOWS[0];
        winSel.defaultValue = CourierData.TIME_WINDOWS[0];
      }

      dateEl.min = today;
      dateEl.max = maxDate;
      if (!dateEl.value) dateEl.value = today;
      dateEl.defaultValue = today;

      if (!weightEl.value) weightEl.value = "2.0";
      weightEl.defaultValue = "2.0";
      fragileEl.type = "checkbox";
      fragileEl.defaultChecked = false;
    }
  }

  /**
   * Return the complete state snapshot exposed to `website_get_courier_state`.
   * Excludes other visitors' shipments and sensitive PII fields.
   *
   * :return: Plain JSON state object.
   */
  getState() {
    let latestShipment = null;
    if (this.confirmedCode) {
      for (const s of this.store.shipments) {
        if (s.code === this.confirmedCode) {
          latestShipment = CourierStore.publicShipment(s);
          break;
        }
      }
    }
    let lookupPanel = null;
    if (this.managed) {
      const looked = this.store.lookUpShipment(this.managed);
      if (looked.ok) {
        lookupPanel = {
          shipment: looked.shipment,
          cancellable: looked.cancellable,
          cancellation: looked.cancellation,
          note: looked.note,
        };
      }
    }
    return Object.assign(CourierStore.publicSiteState(), {
      lastQuote: this.lastQuote ? JSON.parse(JSON.stringify(this.lastQuote)) : null,
      latestShipment,
      lookupPanel,
      pageFacts: factsIn(this.doc),
    });
  }

  /**
   * Read-only delivery quote operation wrapped by `website_quote_delivery`.
   * Leaves the DOM untouched.
   *
   * :param args: Quote inputs.
   * :return: Quote result or refusal.
   */
  quoteDelivery(args) {
    return this.store.quoteDelivery(args);
  }

  /**
   * Read-only scheduling validation wrapped by `AssistantMount.reviewDetails`.
   *
   * :param args: Full scheduling arguments including expectedFeeCents.
   * :return: Validation result or refusal.
   */
  checkSchedule(args) {
    return this.store.checkSchedule(args);
  }

  /**
   * Schedule a courier pickup and update confirmation UI without moving focus or resetting inputs.
   *
   * :param args: Scheduling request and visitor details.
   * :return: Scheduled shipment receipt or refusal.
   */
  scheduleDelivery(args) {
    const res = this.store.scheduleDelivery(args);
    if (!res.ok) {
      return res;
    }
    this.clearDispatchErrors();
    this.confirmedCode = res.shipment.code;
    this.renderConfirmation(res);
    this.updateDispatchPreview();
    this.announce(`Pickup scheduled. Tracking code ${res.shipment.code}.`);
    return res;
  }

  /**
   * Read-only shipment lookup wrapped by `website_look_up_shipment`.
   * Leaves the DOM untouched and omits phone/addresses/notes.
   *
   * :param args: `{ code, lastName }`.
   * :return: Public shipment view and dynamic cancellation fee/refund or refusal.
   */
  lookUpShipment(args) {
    return this.store.lookUpShipment(args);
  }

  /**
   * Read-only cancellation check wrapped by `AssistantMount.reviewDetails`.
   *
   * :param args: `{ code, lastName, expectedRefundCents }`.
   * :return: Validation result or refusal.
   */
  checkCancel(args) {
    return this.store.checkCancel(args);
  }

  /**
   * Cancel a scheduled shipment and update `#lookup-result` without moving focus.
   *
   * :param args: `{ code, lastName, expectedRefundCents }`.
   * :return: Cancellation receipt or refusal.
   */
  cancelShipment(args) {
    const res = this.store.cancelShipment(args);
    if (!res.ok) {
      return res;
    }
    this.clearLookupErrors();
    this.managed = {
      code: res.shipment.code,
      lastName: String(args.lastName || "").trim(),
    };
    this.managedRefundCents = null;
    this.renderLookupResult({
      ok: true,
      shipment: res.shipment,
      cancellable: false,
      cancellation: null,
      note: res.note,
    });
    this.updateDispatchPreview();
    this.announce(`Shipment ${res.shipment.code} cancelled. Refund ${res.refundFormatted}.`);
    return res;
  }

  /**
   * Handle manual `#quote-form` submission.
   *
   * :param event: Submit event.
   */
  handleQuoteSubmit(event) {
    event.preventDefault();
    const args = {
      zone: this.value("quote-zone"),
      serviceTier: this.value("quote-tier"),
      date: this.value("quote-date"),
      timeWindow: this.value("quote-window") || undefined,
      weightKg: this.rawWeightValue("quote-weight"),
      fragile: Boolean(this.byId("quote-fragile").checked),
    };
    const res = this.store.quoteDelivery(args);
    const errEl = this.byId("quote-error");
    const resultEl = this.byId("quote-result");
    if (!res.ok) {
      this.lastQuote = null;
      errEl.textContent = res.reason;
      errEl.hidden = false;
      resultEl.hidden = true;
      resultEl.replaceChildren();
      this.announce(`Quote check: ${res.reason}`);
      return;
    }
    errEl.textContent = "";
    errEl.hidden = true;
    this.lastQuote = res;
    const nodes = [
      this.element("h3", `Estimated fee: ${res.feeFormatted}`),
      this.element("p", `${res.zoneName} · ${res.serviceTierName} · ${res.dateDisplay} · ${res.weightKg.toFixed(1)} kg`),
    ];
    const list = this.element("ul");
    for (const item of res.breakdown) {
      list.append(this.element("li", `${item.label}: ${item.amount}`));
    }
    nodes.push(list);
    if (res.timeWindow) {
      nodes.push(this.element("p", `Window ${res.timeWindow}: ${res.slotsRemaining} of ${CourierData.MAX_SLOTS_PER_WINDOW} slots available.`));
    } else {
      const avail = res.windows.map((w) => `${w.timeWindow} (${w.slotsRemaining} left)`).join(" · ");
      nodes.push(this.element("p", `Windows: ${avail}`));
    }
    nodes.push(this.element("p", res.cancelPolicy));
    resultEl.replaceChildren(...nodes);
    resultEl.hidden = false;
    this.announce(`Delivery quote is ${res.feeFormatted}.`);
  }

  /**
   * Read the current request fields from `#dispatch-form`.
   *
   * :return: Delivery request object.
   */
  readDispatchRequest() {
    return {
      zone: this.value("dispatch-zone"),
      serviceTier: this.value("dispatch-tier"),
      date: this.value("dispatch-date"),
      timeWindow: this.value("dispatch-window"),
      weightKg: this.rawWeightValue("dispatch-weight"),
      fragile: Boolean(this.byId("dispatch-fragile").checked),
    };
  }

  /**
   * Update the live fee & slot summary preview on `#dispatch-form`.
   */
  updateDispatchPreview() {
    const req = this.readDispatchRequest();
    const lines = this.store.summaryLines(req);
    const box = this.byId("dispatch-summary");
    const nodes = lines.map((line) => this.element("p", line));
    const quote = this.store.quoteDelivery(req);
    if (quote.ok) {
      nodes.push(
        this.element("p", `Slot capacity: ${quote.slotsRemaining} of ${CourierData.MAX_SLOTS_PER_WINDOW} remaining in ${req.timeWindow}.`),
      );
    }
    box.replaceChildren(...nodes);
  }

  /**
   * Handle manual `#dispatch-form` submission.
   *
   * :param event: Submit event.
   */
  handleDispatchSubmit(event) {
    event.preventDefault();
    const req = this.readDispatchRequest();
    const quoteCheck = this.store.quoteDelivery(req);
    const args = {
      ...req,
      expectedFeeCents: quoteCheck.ok ? quoteCheck.feeCents : -1,
      senderFirstName: this.value("dispatch-senderFirstName"),
      senderLastName: this.value("dispatch-senderLastName"),
      senderPhone: this.value("dispatch-senderPhone"),
      pickupAddress: this.value("dispatch-pickupAddress"),
      recipientName: this.value("dispatch-recipientName"),
      recipientAddress: this.value("dispatch-recipientAddress"),
      notes: this.value("dispatch-notes"),
    };
    const res = this.scheduleDelivery(args);
    if (!res.ok) {
      this.showDispatchErrors(res.errors);
      this.announce(`Please check the dispatch form. ${res.reason}`);
      return;
    }
    const form = this.byId("dispatch-form");
    if (
      typeof form.reset === "function" &&
      ((form.elements && form.elements.length > 0) || Object.keys(form.elements || {}).length > 0)
    ) {
      form.reset();
    }
    this.updateDispatchPreview();
    this.byId("dispatch-confirmation").focus();
  }

  /**
   * Render a PII-free scheduling receipt inside `#dispatch-confirmation`.
   *
   * :param res: Receipt from `scheduleDelivery()`.
   */
  renderConfirmation(res) {
    const s = res.shipment;
    const box = this.byId("dispatch-confirmation");
    box.replaceChildren(
      this.element("h3", `Pickup scheduled · Tracking code ${s.code}`),
      this.element("p", `${s.zoneName} · ${s.serviceTierName} · ${s.dateDisplay}, ${s.timeWindow}`),
      this.element("p", `Parcel: ${s.weightKg.toFixed(1)} kg · ${s.fragile ? "Fragile" : "Standard"} · Fee: ${s.feeFormatted}`),
      this.element("p", `Sender: ${s.senderName}`),
      this.element("p", res.cancelPolicy),
    );
    box.hidden = false;
  }

  /**
   * Handle manual `#lookup-form` submission.
   *
   * :param event: Submit event.
   */
  handleLookupSubmit(event) {
    event.preventDefault();
    const code = this.value("lookup-code");
    const lastName = this.value("lookup-lastName");
    const res = this.store.lookUpShipment({ code, lastName });
    if (!res.ok) {
      this.managed = null;
      this.managedRefundCents = null;
      this.showLookupErrors(res.errors);
      this.byId("lookup-result").hidden = true;
      this.byId("lookup-result").replaceChildren();
      this.byId("cancel-shipment-btn").hidden = true;
      this.announce(`Lookup failed: ${res.reason}`);
      return;
    }
    this.clearLookupErrors();
    this.managed = { code: res.shipment.code, lastName };
    this.managedRefundCents = res.cancellable && res.cancellation ? res.cancellation.refundCents : null;
    this.renderLookupResult(res);
    this.byId("lookup-result").focus();
    this.announce(`Found shipment ${res.shipment.code}, status ${res.shipment.status}.`);
  }

  /**
   * Handle manual `#cancel-shipment-btn` click.
   */
  handleCancelClick() {
    if (!this.managed) return;
    const res = this.cancelShipment({
      code: this.managed.code,
      lastName: this.managed.lastName,
      expectedRefundCents: this.managedRefundCents,
    });
    if (!res.ok) {
      const cancelErr = this.byId("cancel-error");
      cancelErr.textContent = res.reason;
      cancelErr.hidden = false;
      this.byId("cancel-shipment-btn").focus();
      this.announce(`Could not cancel: ${res.reason}`);
      return;
    }
    this.byId("lookup-result").focus();
  }

  /**
   * Render a looked-up or cancelled shipment inside `#lookup-result` and toggle `#cancel-shipment-btn`.
   *
   * :param res: Lookup or cancel response containing `shipment`, `cancellable`, `cancellation`, and `note`.
   */
  renderLookupResult(res) {
    const s = res.shipment;
    const box = this.byId("lookup-result");
    box.replaceChildren(
      this.element("h3", `Shipment ${s.code} · ${s.status}`),
      this.element("p", `Sender: ${s.senderName}`),
      this.element("p", `${s.zoneName} · ${s.serviceTierName} · ${s.dateDisplay}, ${s.timeWindow}`),
      this.element("p", `Weight: ${s.weightKg.toFixed(1)} kg · Fee: ${s.feeFormatted}`),
      this.element("p", res.note),
    );
    box.hidden = false;
    const btn = this.byId("cancel-shipment-btn");
    btn.hidden = !res.cancellable;
    btn.disabled = !res.cancellable;
  }

  /**
   * Display dispatch form validation errors in pre-declared `#dispatch-*-error` slots and focus first invalid input.
   *
   * :param errors: Errors keyed by field name.
   */
  showDispatchErrors(errors) {
    this.clearDispatchErrors();
    let firstFocus = null;
    const fieldIdMap = {
      zone: "dispatch-zone",
      serviceTier: "dispatch-tier",
      date: "dispatch-date",
      timeWindow: "dispatch-window",
      weightKg: "dispatch-weight",
      senderFirstName: "dispatch-senderFirstName",
      senderLastName: "dispatch-senderLastName",
      senderPhone: "dispatch-senderPhone",
      pickupAddress: "dispatch-pickupAddress",
      recipientName: "dispatch-recipientName",
      recipientAddress: "dispatch-recipientAddress",
      notes: "dispatch-notes",
    };
    for (const [field, message] of Object.entries(errors || {})) {
      const slotId = CourierPage.DISPATCH_ERROR_FIELDS.includes(field)
        ? `dispatch-${field}-error`
        : "dispatch-error";
      const slot = this.byId(slotId);
      slot.textContent = message;
      slot.hidden = false;
      const inputId = fieldIdMap[field];
      if (inputId) {
        const input = this.byId(inputId);
        input.setAttribute("aria-invalid", "true");
        input.setAttribute("aria-describedby", slotId);
        if (!firstFocus) firstFocus = input;
      }
    }
    firstFocus?.focus();
  }

  /**
   * Clear dispatch form error messages without moving focus.
   */
  clearDispatchErrors() {
    const general = this.byId("dispatch-error");
    general.textContent = "";
    general.hidden = true;
    const fieldIdMap = {
      zone: "dispatch-zone",
      serviceTier: "dispatch-tier",
      date: "dispatch-date",
      timeWindow: "dispatch-window",
      weightKg: "dispatch-weight",
      senderFirstName: "dispatch-senderFirstName",
      senderLastName: "dispatch-senderLastName",
      senderPhone: "dispatch-senderPhone",
      pickupAddress: "dispatch-pickupAddress",
      recipientName: "dispatch-recipientName",
      recipientAddress: "dispatch-recipientAddress",
      notes: "dispatch-notes",
    };
    for (const field of CourierPage.DISPATCH_ERROR_FIELDS) {
      const slot = this.byId(`dispatch-${field}-error`);
      slot.textContent = "";
      slot.hidden = true;
      const inputId = fieldIdMap[field];
      if (inputId) {
        const input = this.byId(inputId);
        input.removeAttribute("aria-invalid");
        input.removeAttribute("aria-describedby");
      }
    }
  }

  /**
   * Display lookup form validation errors in pre-declared slots and focus first invalid input.
   *
   * :param errors: Errors keyed by `code` or `lastName`.
   */
  showLookupErrors(errors) {
    this.clearLookupErrors();
    let firstFocus = null;
    for (const [field, message] of Object.entries(errors || {})) {
      const slotId = CourierPage.LOOKUP_ERROR_FIELDS.includes(field)
        ? `lookup-${field}-error`
        : "lookup-error";
      const slot = this.byId(slotId);
      slot.textContent = message;
      slot.hidden = false;
      if (field === "code" || field === "lastName") {
        const input = this.byId(`lookup-${field}`);
        input.setAttribute("aria-invalid", "true");
        input.setAttribute("aria-describedby", slotId);
        if (!firstFocus) firstFocus = input;
      }
    }
    firstFocus?.focus();
  }

  /**
   * Clear lookup and cancel error slots without moving focus.
   */
  clearLookupErrors() {
    for (const id of ["lookup-error", "lookup-code-error", "lookup-lastName-error", "cancel-error"]) {
      const slot = this.byId(id);
      slot.textContent = "";
      slot.hidden = true;
    }
    for (const field of CourierPage.LOOKUP_ERROR_FIELDS) {
      const input = this.byId(`lookup-${field}`);
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
    }
  }

  /**
   * Read an input's trimmed string value, or convert numeric text cleanly for weight inputs.
   *
   * :param id: Input element ID.
   * :return: Trimmed numeric/string value.
   */
  rawWeightValue(id) {
    const raw = this.value(id);
    if (raw === "") return "";
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : raw;
  }

  byId(id) {
    return this.doc.getElementById(id);
  }

  value(id) {
    return String(this.byId(id).value || "").trim();
  }

  element(tag, text = "", className = "") {
    const el = this.doc.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    return el;
  }

  announce(message) {
    this.byId("status").textContent = message;
  }
}

/**
 * Boot controller keeping the singleton running page in `App.page`.
 */
export class App {
  /** Singleton running page instance, or null when loaded outside the courier page. */
  static page = null;

  /**
   * Read public page facts from a live or parsed index.html document.
   *
   * :param doc: Document or StubDocument.
   * :return: Facts map `{ topic: { text, links } }`.
   */
  static factsIn(doc) {
    return factsIn(doc);
  }

  /**
   * Initialize `CourierPage` with a fresh `CourierStore`.
   *
   * :param doc: Page document.
   * :return: Started `CourierPage`.
   */
  static start(doc) {
    const page = new CourierPage(doc, new CourierStore());
    page.start();
    return page;
  }
}

function hasCourierPageDom(doc) {
  if (!doc || typeof doc.getElementById !== "function") return false;
  if (doc.knownIds instanceof Set) return doc.knownIds.has("quote-form");
  return Boolean(doc.getElementById("quote-form"));
}

// Guard top-level DOM initialization so importing helpers outside index.html (e.g. bridge frames) never touches missing elements.
if (typeof document !== "undefined" && hasCourierPageDom(document)) {
  App.page = App.start(document);
}
