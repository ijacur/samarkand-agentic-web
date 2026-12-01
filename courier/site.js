// Mounts the assistant inside index.html using the runtime in ./runtime/.
// Imports ./script.js by the same URL index.html loads so reviewDetails() shares App.page.
import { App } from "./script.js";

/**
 * Boots the browser runtime in `#assistant` and provides visitor-facing
 * confirmation dialogs for irreversible courier actions.
 */
export class AssistantMount {
  /** Opening chat greeting once the visitor has a key configured. */
  static GREETING =
    "I can quote Samarkand courier fees, check pickup windows, schedule or cancel a shipment, look up a tracking code, and ask Registon Craft & Footwear what handmade crafts or footwear it offers and how to order.";

  /** Confirmation dialog wording for each local-only irreversible action. */
  static DIALOGS = {
    schedule_delivery: {
      title: "Schedule this courier pickup?",
      sentence: "We will schedule this Samarkand Express Courier pickup with the details below.",
      confirm: "Schedule pickup",
      decline: "Don't schedule",
    },
    cancel_shipment: {
      title: "Cancel this shipment?",
      sentence: "We will cancel this shipment and apply the refund and cancellation fee shown below.",
      confirm: "Cancel shipment",
      decline: "Keep shipment",
    },
  };

  /**
   * Boot the runtime and update `#assistant-status`.
   *
   * :return: The runtime engine, or null if startup fails.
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

      const needsKey =
        !booted.engine.mockLLM &&
        (!booted.engine.byokKey || booted.engine.byokKey === "demo");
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
   * Replace the runtime's default opening bot message with `GREETING`.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Show this site's own confirmation dialog for single local-only `DIALOGS` actions;
   * delegate partner actions and other bundles to the runtime's default dialog.
   *
   * :param items: Actions awaiting visitor confirmation.
   * :return: True if confirmed.
   */
  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(
            `Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`,
          );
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
   * Wrap the runtime's partner consent card to manage accessible focus cleanly.
   *
   * :param info: Consent card metadata.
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
   * Name the newest consent card after its title and move focus there unless the
   * visitor is actively typing inside the page's own forms.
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
   * Build structured confirmation dialog content for an action.
   *
   * :param item: Action invocation descriptor.
   * :return: Dialog words, readable details, optional refusal, and raw JSON.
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
   * Compute readable confirmation details or `{ refusal }` using `App.page`'s own checks.
   *
   * :param action: Action name.
   * :param args: Action arguments.
   * :return: Details object or `{ refusal }`.
   */
  static reviewDetails(action, args) {
    if (action === "schedule_delivery") {
      const check = App.page.checkSchedule(args);
      if (!check.ok) {
        return { refusal: check.reason };
      }
      const q = check.quote;
      const d = check.details;
      return {
        "Zone": q.zoneName,
        "Service tier": q.serviceTierName,
        "Pickup": `${q.dateDisplay}, ${q.timeWindow}`,
        "Parcel": `${q.weightKg.toFixed(1)} kg (${q.fragile ? "Fragile handling" : "Standard handling"})`,
        "Total fee": `${q.feeFormatted} (${q.breakdown.map((b) => `${b.label}: ${b.amount}`).join("; ")})`,
        "Cancellation": check.cancelPolicy,
        "Sender": `${d.senderFirstName} ${d.senderLastName}`,
        "Sender phone": d.senderPhone,
        "Pickup address": d.pickupAddress,
        "Recipient": d.recipientName,
        "Delivery address": d.recipientAddress,
        "Notes": d.notes || "None",
      };
    }
    if (action === "cancel_shipment") {
      const check = App.page.checkCancel(args);
      if (!check.ok) {
        return { refusal: check.reason };
      }
      const s = check.shipment;
      const c = check.cancellation;
      return {
        "Tracking code": s.code,
        "Sender": s.senderName,
        "Zone": s.zoneName,
        "Service tier": s.serviceTierName,
        "Pickup": `${s.dateDisplay}, ${s.timeWindow}`,
        "Shipment fee": s.feeFormatted,
        "Cancellation fee": `${c.cancelFeeFormatted} (${c.rule})`,
        "Refund": c.refundFormatted,
      };
    }
    return {};
  }

  /**
   * Render and show the accessible `<dialog class="assistant-review">` modal.
   *
   * :param content: Content built by `dialogContent()`.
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

  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
