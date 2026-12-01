import { App } from "./script.js";

/**
 * Boots the browser runtime in the Registon Craft & Footwear assistant section and
 * provides visitor confirmation dialogs for irreversible actions.
 */
export class AssistantMount {
  static GREETING = "I can check live sizes, stock, and pickup or courier quotes for our Samarkand boots, chapans, and ceramics, update your bag, place an order with your confirmation, look up an order by code and last name, or ask Samarkand Express Courier to quote or schedule parcel delivery.";

  static DIALOGS = {
    place_boutique_order: {
      title: "Place this boutique order?",
      sentence: "We will reserve inventory stock and record your boutique order with the details below.",
      confirm: "Place boutique order",
      decline: "Don't order",
    },
  };

  /**
   * Boot the runtime and report the result in #assistant-status.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      const needsKey = !booted.engine.mockLLM
        && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      status.textContent = needsKey
        ? "Assistant needs your AI provider key. Add it in AI model settings below."
        : "Assistant connected to this page.";
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      status.textContent = "The assistant could not load. You can still use the page directly.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Replace the runtime's general first chat message with GREETING.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Ask the visitor to confirm actions before they run.
   *
   * :param items: Actions waiting for confirmation.
   * :return: True when the visitor confirms.
   * :raises Error: When the site refuses the call or bundles an irreversible action.
   */
  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(`Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`);
        }
      }
    }
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /**
   * Ask the visitor whether to contact a partner site and manage accessible focus.
   *
   * :param info: Consent card information.
   * :return: Visitor decision ("allow", "always", or "decline").
   */
  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Label the newest consent card and move focus to its title unless typing in page form.
   */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    title.tabIndex = -1;
    title.focus();
  }

  /**
   * Build the structured confirmation dialog content from DIALOGS and reviewDetails().
   *
   * :param item: Pending action item.
   * :return: Dialog words, details, refusal, and exact technical text.
   */
  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /**
   * Compute readable details for place_boutique_order via App.page.checkOrder(args).
   * Returns {refusal} when the store check rejects the arguments.
   *
   * :param action: Action name.
   * :param args: Action arguments.
   * :return: Label-to-value map or {refusal}.
   */
  static reviewDetails(action, args) {
    if (action === "place_boutique_order") {
      const check = App.page.checkOrder(args);
      if (!check.ok) {
        return { refusal: check.reason };
      }
      const details = {
        Items: check.summaryLines.join("; "),
        "Total weight": `${check.totals.totalWeightKg} kg`,
        Subtotal: check.totals.subtotalFormatted,
        Fulfillment: check.contact.fulfillment === "courier"
          ? `Courier — ${check.contact.zoneLabel}`
          : "Atelier pickup (18 Registon St)",
      };
      if (check.contact.fulfillment === "courier") {
        details["Courier dispatch"] = check.totals.dispatchFeeFormatted;
        if (check.totals.fragileFeeCents > 0) {
          details["Fragile crate fee"] = check.totals.fragileFeeFormatted;
        }
        details.Address = check.contact.address;
      }
      details.Total = check.totals.totalFormatted;
      details.Customer = `${check.contact.firstName} ${check.contact.lastName}`;
      details.Email = check.contact.email;
      details.Phone = check.contact.phone;
      if (check.contact.notes) {
        details.Notes = check.contact.notes;
      }
      return details;
    }
    return {};
  }

  /**
   * Open the modal confirmation dialog with initial focus on the heading.
   *
   * :param content: Dialog content from dialogContent().
   * :param resolve: Promise callback receiving boolean confirmation.
   */
  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      exact.open = true;
    }
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  /**
   * Remove closed confirmation dialog and resolve promise.
   *
   * :param dialog: Closed dialog element.
   * :param resolve: Callback receiving true iff returnValue === "confirm".
   */
  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  /**
   * Return focus to the chat input when focus fell to body or null.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
