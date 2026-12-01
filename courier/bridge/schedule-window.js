// Partner-facing courier scheduling window opened on Samarkand Express Courier's origin.
// Visitor enters sender/recipient names, phone, and addresses locally here so PII never
// travels through the partner's chat or agent context.
import { CourierData } from "../js/site-data.js";
import { CourierStore } from "../js/site-store.js";

/**
 * Shares `schedule_courier_from_partner` with authorized partner origins via a local
 * confirmation window (`confirmsInWindow: true`).
 */
export class ScheduleWindow {
  /** Exact partner origins permitted to open this scheduling window. Never "*". */
  static CALLERS = [
    "https://samarkand-boutique.vercel.app",
  ];

  /** Visitor-entered fields kept strictly local inside this confirmation window. */
  static FIELDS = [
    {
      name: "senderFirstName",
      label: "Sender first name",
      type: "text",
      autocomplete: "given-name",
      maxLength: 60,
      required: true,
    },
    {
      name: "senderLastName",
      label: "Sender last name",
      type: "text",
      autocomplete: "family-name",
      maxLength: 60,
      required: true,
    },
    {
      name: "senderPhone",
      label: "Sender phone",
      type: "tel",
      autocomplete: "tel",
      maxLength: 25,
      required: true,
    },
    {
      name: "pickupAddress",
      label: "Pickup street address",
      type: "text",
      autocomplete: "street-address",
      maxLength: 160,
      required: true,
    },
    {
      name: "recipientName",
      label: "Recipient name",
      type: "text",
      autocomplete: "name",
      maxLength: 80,
      required: true,
    },
    {
      name: "recipientAddress",
      label: "Delivery street address",
      type: "text",
      autocomplete: "street-address",
      maxLength: 160,
      required: true,
    },
    {
      name: "notes",
      label: "Delivery notes (optional)",
      type: "textarea",
      autocomplete: "off",
      maxLength: 300,
      required: false,
    },
  ];

  static SITE_NAME = "Samarkand Express Courier";
  static CONFIRM_LABEL = "Schedule courier pickup";
  static CANCEL_LABEL = "Don't dispatch";

  /**
   * Return the bridge action definition for `schedule_courier_from_partner`.
   *
   * :return: Bridge action definition object.
   */
  static definition() {
    return {
      name: "schedule_courier_from_partner",
      description:
        "Schedule a Samarkand Express Courier pickup from a partner site in one call. Call quote_delivery first and pass its feeCents as expectedFeeCents. A window opens on Samarkand Express Courier where the visitor checks the summary and types their own sender/recipient names, phone, and addresses, so never ask for them. Returns only once the visitor confirms or cancels there, giving code, status, route, window, feeFormatted, and cancelPolicy.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: ScheduleWindow.CALLERS,
      confirmsInWindow: true,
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
        ],
        properties: {
          zone: {
            type: "string",
            enum: CourierData.zoneIds(),
            description: "Delivery zone id from quote_delivery.",
          },
          serviceTier: {
            type: "string",
            enum: CourierData.tierIds(),
            description: "Service tier id: standard or express.",
          },
          date: {
            type: "string",
            format: "date",
            description: "Pickup date as YYYY-MM-DD.",
          },
          timeWindow: {
            type: "string",
            enum: CourierData.TIME_WINDOWS.slice(),
            description: "Pickup window: 09:00-12:00, 13:00-17:00, or 18:00-21:00.",
          },
          weightKg: {
            type: "number",
            minimum: 0,
            maximum: 100,
            description: "Parcel weight in kilograms (0.1 to 30.0).",
          },
          fragile: {
            type: "boolean",
            description: "True if fragile parcel handling (+$3.50) is required.",
          },
          expectedFeeCents: {
            type: "integer",
            minimum: 0,
            maximum: 1000000,
            description: "feeCents returned by quote_delivery.",
          },
          parcelSummary: {
            type: "string",
            maxLength: 100,
            description: "Optional non-personal parcel description (max 100 chars).",
          },
        },
      },
      execute: ScheduleWindow.start,
    };
  }

  /**
   * Validate the request against courier rules before opening any window.
   *
   * :param args: Validated bridge arguments.
   * :param context: Bridge call context with `callerOrigin`.
   * :return: Immediate refusal object or a promise resolving after visitor action.
   */
  static start(args, context) {
    const store = new CourierStore();
    const problem = store.problem(args);
    if (problem) {
      return {
        ok: false,
        reason: problem,
      };
    }
    const state = {
      store,
      request: args,
      caller: ScheduleWindow.hostOf(context?.callerOrigin),
      done: false,
      inputs: {},
    };
    return new Promise(ScheduleWindow.showForm.bind(null, state));
  }

  /**
   * Render the courier header, caller notice, summary card, and details form.
   *
   * :param state: Window state.
   * :param resolve: Action promise resolver.
   */
  static showForm(state, resolve) {
    state.resolve = resolve;
    document.title = ScheduleWindow.SITE_NAME;
    ScheduleWindow.addStyles();
    const box = ScheduleWindow.element("main", "");
    box.append(
      ScheduleWindow.intro(state),
      ScheduleWindow.summaryCard(state),
      ScheduleWindow.form(state, box),
    );
    document.body.append(ScheduleWindow.header(), box);
    state.inputs[ScheduleWindow.FIELDS[0].name].focus();
  }

  static addStyles() {
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../styles.css", import.meta.url).href;
    document.head.append(sheet);
  }

  static header() {
    const header = document.createElement("header");
    header.className = "site-header";
    header.append(ScheduleWindow.element("span", ScheduleWindow.SITE_NAME, "brand"));
    return header;
  }

  static intro(state) {
    const intro = ScheduleWindow.element("section", "", "intro");
    intro.append(
      ScheduleWindow.element("h1", "Confirm your Samarkand courier pickup"),
      ScheduleWindow.element(
        "p",
        `The assistant on ${state.caller} asked us to schedule this pickup for you. Type your sender and recipient details here, never in the chat. When you confirm, only your tracking code and dispatch summary go back to ${state.caller}.`,
      ),
    );
    return intro;
  }

  static summaryCard(state) {
    const card = ScheduleWindow.element("section", "", "panel");
    card.setAttribute("aria-label", "Pickup summary and fee");
    card.append(ScheduleWindow.element("h2", "Pickup summary"));
    for (const line of state.store.summaryLines(state.request)) {
      card.append(ScheduleWindow.element("p", line));
    }
    return card;
  }

  static form(state, box) {
    const form = ScheduleWindow.element("form", "", "panel");
    form.noValidate = true;
    state.form = form;
    state.messages = {};
    state.messages.request = ScheduleWindow.message("request");
    state.messages.request.setAttribute("role", "alert");

    const fieldset = document.createElement("fieldset");
    fieldset.append(ScheduleWindow.element("legend", "Sender and delivery details"));
    for (const field of ScheduleWindow.FIELDS) {
      fieldset.append(ScheduleWindow.field(state, field));
    }

    const confirmButton = ScheduleWindow.element("button", ScheduleWindow.CONFIRM_LABEL);
    confirmButton.type = "submit";
    const cancelButton = ScheduleWindow.element("button", ScheduleWindow.CANCEL_LABEL, "secondary");
    cancelButton.type = "button";
    const actions = ScheduleWindow.element("div", "", "actions");
    actions.append(confirmButton, cancelButton);
    form.append(state.messages.request, fieldset, actions);
    form.addEventListener("submit", ScheduleWindow.submit.bind(null, state, box));
    cancelButton.addEventListener("click", ScheduleWindow.cancel.bind(null, state, box));
    return form;
  }

  static field(state, field) {
    const id = `schedule-${field.name}`;
    const wrap = ScheduleWindow.element("div", "", "field");
    const label = ScheduleWindow.element("label", field.label);
    label.htmlFor = id;
    const input = document.createElement(field.type === "textarea" ? "textarea" : "input");
    input.id = id;
    input.name = field.name;
    if (field.type !== "textarea") {
      input.type = field.type;
    } else {
      input.rows = 2;
    }
    input.autocomplete = field.autocomplete;
    input.maxLength = field.maxLength;
    input.required = field.required !== false;
    state.inputs[field.name] = input;
    if (!Object.hasOwn(state.form.elements, field.name)) {
      try {
        state.form.elements[field.name] = input;
      } catch {
        // Real HTMLFormControlsCollection manages named elements natively.
      }
    }
    state.messages[field.name] = ScheduleWindow.message(field.name);
    input.setAttribute("aria-describedby", state.messages[field.name].id);
    wrap.append(label, input, state.messages[field.name]);
    return wrap;
  }

  static submit(state, box, event) {
    event.preventDefault();
    if (state.done) {
      return;
    }
    const details = {};
    for (const field of ScheduleWindow.FIELDS) {
      details[field.name] = state.inputs[field.name].value;
    }
    const errors = state.store.detailErrors(state.request, details);
    ScheduleWindow.showErrors(state, errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    const done = state.store.submit(state.request, details);
    if (!done.ok) {
      ScheduleWindow.showErrors(state, { request: done.reason });
      return;
    }
    state.done = true;
    box.replaceChildren(ScheduleWindow.confirmation(state, done));
    state.resolve(ScheduleWindow.result(done));
  }

  static showErrors(state, errors) {
    let first = null;
    for (const name of Object.keys(state.messages)) {
      const text = errors[name] || "";
      state.messages[name].textContent = text;
      state.messages[name].hidden = !text;
      const input = state.inputs[name];
      if (input) {
        input.setAttribute("aria-invalid", text ? "true" : "false");
        if (text && !first) first = input;
      }
    }
    first?.focus();
  }

  static confirmation(state, done) {
    const box = ScheduleWindow.element("section", "", "confirmation");
    box.append(
      ScheduleWindow.element("h2", `Pickup scheduled · ${done.code}`),
      ScheduleWindow.element("p", `${done.zoneName} · ${done.serviceTierName} · ${done.dateDisplay}, ${done.timeWindow}`),
      ScheduleWindow.element("p", `Fee: ${done.feeFormatted}. ${done.cancelPolicy}`),
      ScheduleWindow.element("p", `This window closes now. The chat on ${state.caller} receives only your tracking code and dispatch summary.`),
    );
    return box;
  }

  static cancel(state, box) {
    if (state.done) {
      return;
    }
    state.done = true;
    const notice = ScheduleWindow.element("section", "", "panel");
    notice.append(
      ScheduleWindow.element("h2", "Dispatch cancelled"),
      ScheduleWindow.element("p", `Nothing was scheduled. This window closes now, and the chat on ${state.caller} continues.`),
    );
    box.replaceChildren(notice);
    state.resolve({
      ok: false,
      reason: "The visitor cancelled in Samarkand Express Courier's window. Nothing was scheduled.",
    });
  }

  /**
   * Build the PII-free receipt sent back to the calling partner assistant.
   *
   * :param done: Stored submission result from `CourierStore.submit()`.
   * :return: Sanitized receipt omitting all visitor-typed PII.
   */
  static result(done) {
    return {
      ok: true,
      code: done.code,
      status: done.status,
      zone: done.zone,
      serviceTier: done.serviceTier,
      date: done.date,
      dateDisplay: done.dateDisplay,
      timeWindow: done.timeWindow,
      feeFormatted: done.feeFormatted,
      cancelPolicy: done.cancelPolicy,
      note: "Scheduled. The visitor checked the dispatch summary and entered their contact and address details in Samarkand Express Courier's window, which has now closed.",
    };
  }

  static hostOf(origin) {
    try {
      return new URL(origin).host;
    } catch {
      return "another site";
    }
  }

  static element(tag, text, className = "") {
    const el = document.createElement(tag);
    el.textContent = text;
    if (className) el.className = className;
    return el;
  }

  static message(name) {
    const line = ScheduleWindow.element("p", "", "field-error");
    line.id = `schedule-${name}-error`;
    line.hidden = true;
    return line;
  }
}
