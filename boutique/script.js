import { BoutiqueData } from "./js/site-data.js";
import { BoutiqueStore } from "./js/site-store.js";
import { factsIn } from "./js/page-facts.js";

export { factsIn };

/**
 * Page controller managing the Registon Craft & Footwear storefront DOM and shared
 * operations called by both manual UI handlers and site-actions.js.
 */
class BoutiquePage {
  constructor() {
    this.store = new BoutiqueStore();
    this.selectedCategory = "all";
    this.cardControls = new Map();
    this.el = {
      filterAll: document.getElementById("filter-all"),
      filterFootwear: document.getElementById("filter-footwear"),
      filterApparel: document.getElementById("filter-apparel"),
      filterCeramics: document.getElementById("filter-ceramics"),
      catalogList: document.getElementById("catalog-list"),
      catalogError: document.getElementById("catalog-error"),
      bagItems: document.getElementById("bag-items"),
      bagCount: document.getElementById("bag-count"),
      bagSubtotal: document.getElementById("bag-subtotal"),
      bagWeight: document.getElementById("bag-weight"),
      bagVersion: document.getElementById("bag-version"),
      bagError: document.getElementById("bag-error"),
      checkoutForm: document.getElementById("checkout-form"),
      firstName: document.getElementById("firstName"),
      lastName: document.getElementById("lastName"),
      email: document.getElementById("email"),
      phone: document.getElementById("phone"),
      fulfillment: document.getElementById("fulfillment"),
      zoneField: document.getElementById("zone-field"),
      zone: document.getElementById("zone"),
      addressField: document.getElementById("address-field"),
      address: document.getElementById("address"),
      notes: document.getElementById("notes"),
      checkoutSubtotal: document.getElementById("checkout-subtotal"),
      checkoutDispatch: document.getElementById("checkout-dispatch"),
      checkoutFragile: document.getElementById("checkout-fragile"),
      checkoutTotal: document.getElementById("checkout-total"),
      checkoutError: document.getElementById("checkout-error"),
      orderConfirmation: document.getElementById("order-confirmation"),
      lookupForm: document.getElementById("lookup-form"),
      lookupCode: document.getElementById("lookup-code"),
      lookupLastName: document.getElementById("lookup-last-name"),
      lookupError: document.getElementById("lookup-error"),
      lookupResult: document.getElementById("lookup-result"),
    };

    if (!this.el.fulfillment.value) {
      this.el.fulfillment.value = "pickup";
    }
    this.populateZoneOptions();
    this.bindEvents();
    this.renderAll();
  }

  /**
   * Populate courier zone options inside #zone so live DOM and StubDocument share them.
   */
  populateZoneOptions() {
    const placeholder = new Option("Select a Samarkand zone", "");
    const options = [placeholder];
    for (const zone of BoutiqueData.ZONES) {
      options.push(new Option(`${zone.label} — ${zone.dispatchFeeFormatted}`, zone.id));
    }
    const previous = this.el.zone.value || "";
    this.el.zone.replaceChildren(...options);
    this.el.zone.value = previous;
  }

  /**
   * Attach manual UI event handlers. Focus moves, setCustomValidity, and form resets live
   * strictly inside these handlers, never inside shared App.page operations.
   */
  bindEvents() {
    this.el.filterAll.addEventListener("click", () => this.setCategory("all"));
    this.el.filterFootwear.addEventListener("click", () => this.setCategory("footwear"));
    this.el.filterApparel.addEventListener("click", () => this.setCategory("apparel"));
    this.el.filterCeramics.addEventListener("click", () => this.setCategory("ceramics"));

    this.el.fulfillment.addEventListener("change", () => {
      this.syncFulfillmentVisibility();
      this.renderTotals();
    });
    this.el.zone.addEventListener("change", () => {
      this.renderTotals();
    });
    this.el.checkoutForm.addEventListener("submit", (event) => {
      event.preventDefault();
      this.handleCheckoutSubmit();
    });
    this.el.lookupForm.addEventListener("submit", (event) => {
      event.preventDefault();
      this.handleLookupSubmit();
    });
  }

  /**
   * Clear a pre-declared alert slot without moving focus.
   *
   * :param slot: Alert paragraph element.
   */
  static clearSlot(slot) {
    slot.textContent = "";
    slot.hidden = true;
  }

  /**
   * Show an error message inside a pre-declared alert slot without moving focus.
   *
   * :param slot: Alert paragraph element.
   * :param message: Human-readable error message.
   */
  static showSlot(slot, message) {
    slot.textContent = message;
    slot.hidden = false;
  }

  /**
   * Return the list of catalog item IDs.
   *
   * :return: Array of catalog item IDs.
   */
  catalogIds() {
    return BoutiqueData.catalogIds();
  }

  /**
   * Pure read of current store state and public page facts. Changes no DOM or store state.
   *
   * :return: Store state plus pageFacts.
   */
  getState() {
    return {
      ...this.store.getState(),
      pageFacts: factsIn(document),
    };
  }

  /**
   * Pure read quoting one item, size, quantity, and fulfillment option. Changes no state.
   *
   * :param args: Quote request object.
   * :return: Quote result or {ok: false, reason, field}.
   */
  checkItemQuote(args) {
    return this.store.checkItemQuote(args);
  }

  /**
   * Pure read checking all order requirements without mutating store or DOM state.
   *
   * :param args: Order fields.
   * :return: Check result or {ok: false, reason, field, errors}.
   */
  checkOrder(args) {
    return this.store.checkOrder(args);
  }

  /**
   * Pure read looking up an order by exact code and last name. Changes no page state.
   *
   * :param args: Lookup arguments ({code, lastName}).
   * :return: Safe order summary or {ok: false, reason, field}.
   */
  lookUpOrder(args) {
    return this.store.lookUpOrder(args);
  }

  /**
   * Shared write operation: add one item & size to the bag and refresh page panels.
   *
   * :param args: {itemId, size, quantity}.
   * :return: Store result.
   */
  addToBag(args) {
    BoutiquePage.clearSlot(this.el.catalogError);
    BoutiquePage.clearSlot(this.el.bagError);
    const result = this.store.addToBag(args);
    if (!result.ok) {
      BoutiquePage.showSlot(this.el.bagError, result.reason);
      return result;
    }
    this.renderAll();
    return result;
  }

  /**
   * Shared write operation: atomically update exact quantities in the bag and refresh DOM.
   *
   * :param args: {lines: [{itemId, size, quantity}]}.
   * :return: Store result.
   */
  setBagQuantities(args) {
    BoutiquePage.clearSlot(this.el.bagError);
    const result = this.store.setBagQuantities(args);
    if (!result.ok) {
      BoutiquePage.showSlot(this.el.bagError, result.reason);
      return result;
    }
    this.renderAll();
    return result;
  }

  /**
   * Shared irreversible operation: place the boutique order, update stock/bag/confirmation
   * panels on the page, and return the safe receipt. Moves no focus and resets no form.
   *
   * :param args: Checkout arguments.
   * :return: Order receipt or {ok: false, reason, field, errors}.
   */
  placeOrder(args) {
    BoutiquePage.clearSlot(this.el.checkoutError);
    const result = this.store.placeOrder(args);
    if (!result.ok) {
      BoutiquePage.showSlot(this.el.checkoutError, result.reason);
      return result;
    }
    this.renderOrderConfirmation(result.order);
    this.renderAll();
    return result;
  }

  /**
   * Switch the active catalog category filter and re-render catalog cards.
   *
   * :param category: "all", "footwear", "apparel", or "ceramics".
   */
  setCategory(category) {
    this.selectedCategory = category;
    const buttons = [
      ["all", this.el.filterAll],
      ["footwear", this.el.filterFootwear],
      ["apparel", this.el.filterApparel],
      ["ceramics", this.el.filterCeramics],
    ];
    for (const [name, btn] of buttons) {
      const active = name === category;
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      if (btn.classList) {
        btn.classList.toggle("active", active);
      } else {
        btn.setAttribute("class", active ? "filter-btn active" : "filter-btn");
      }
    }
    this.renderCatalog();
  }

  /**
   * Sync visibility and required flags on courier zone and address fields.
   */
  syncFulfillmentVisibility() {
    const isCourier = this.el.fulfillment.value === "courier";
    this.el.zoneField.hidden = !isCourier;
    this.el.addressField.hidden = !isCourier;
    this.el.zone.required = isCourier;
    this.el.address.required = isCourier;
  }

  /**
   * Re-render catalog, bag, and checkout quote summary from live store state.
   */
  renderAll() {
    this.syncFulfillmentVisibility();
    this.renderCatalog();
    this.renderBag();
    this.renderTotals();
  }

  /**
   * Render filtered product cards into #catalog-list without innerHTML.
   */
  renderCatalog() {
    const state = this.store.getPublicCatalogState();
    const visibleItems = state.catalog.filter(
      (item) => this.selectedCategory === "all" || item.category === this.selectedCategory,
    );
    this.cardControls.clear();
    const cards = [];

    for (const item of visibleItems) {
      const card = document.createElement("article");
      card.className = "product-card";

      const top = document.createElement("div");
      top.className = "product-top";
      const title = document.createElement("h3");
      title.className = "product-title";
      title.textContent = item.name;
      const price = document.createElement("span");
      price.className = "product-price";
      price.textContent = item.priceFormatted;
      top.append(title, price);

      const meta = document.createElement("div");
      meta.className = "product-meta";
      const catPill = document.createElement("span");
      catPill.className = "pill";
      catPill.textContent = item.category;
      const weightPill = document.createElement("span");
      weightPill.className = "pill";
      weightPill.textContent = `${item.weightKg} kg`;
      meta.append(catPill, weightPill);
      if (item.fragile) {
        const fragilePill = document.createElement("span");
        fragilePill.className = "pill pill-fragile";
        fragilePill.textContent = "Fragile ($4.00 courier crate)";
        meta.append(fragilePill);
      }

      const desc = document.createElement("p");
      desc.className = "product-desc";
      desc.textContent = item.description;

      const stockLine = document.createElement("p");
      stockLine.className = "product-meta";
      const sizeLabels = Object.entries(item.sizes).map(
        ([sz, count]) => `${sz}: ${count > 0 ? `${count} left` : "out of stock"}`,
      );
      stockLine.textContent = `Stock — ${sizeLabels.join(" · ")}`;

      const controls = document.createElement("div");
      controls.className = "card-controls";

      const sizeSelect = document.createElement("select");
      sizeSelect.setAttribute("aria-label", `Size for ${item.name}`);
      let firstAvailable = "";
      for (const [sz, count] of Object.entries(item.sizes)) {
        const label = count > 0 ? `${sz} (${count} left)` : `${sz} (out of stock)`;
        const opt = new Option(label, sz);
        sizeSelect.append(opt);
        if (!firstAvailable && count > 0) {
          firstAvailable = sz;
        }
      }
      sizeSelect.value = firstAvailable || Object.keys(item.sizes)[0];

      const qtyInput = document.createElement("input");
      qtyInput.type = "number";
      qtyInput.min = "1";
      qtyInput.max = String(BoutiqueData.MAX_LINE_QTY);
      qtyInput.value = "1";
      qtyInput.setAttribute("aria-label", `Quantity for ${item.name}`);

      controls.append(sizeSelect, qtyInput);

      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "primary-btn";
      addBtn.textContent = "Add to bag";
      addBtn.addEventListener("click", () => {
        const qty = Number.parseInt(qtyInput.value, 10);
        const res = this.addToBag({
          itemId: item.id,
          size: sizeSelect.value,
          quantity: Number.isNaN(qty) ? 0 : qty,
        });
        if (!res.ok) {
          BoutiquePage.showSlot(this.el.catalogError, res.reason);
          qtyInput.focus();
        }
      });

      this.cardControls.set(item.id, { card, sizeSelect, qtyInput, addBtn });
      card.append(top, meta, desc, stockLine, controls, addBtn);
      cards.push(card);
    }

    this.el.catalogList.replaceChildren(...cards);
  }

  /**
   * Render the active bag lines, count, subtotal, weight, and bagVersion.
   */
  renderBag() {
    const state = this.store.getState();
    this.el.bagCount.textContent = String(state.bagCount);
    this.el.bagSubtotal.textContent = state.bagSubtotalFormatted;
    this.el.bagWeight.textContent = `${state.bagTotalWeightKg} kg`;
    this.el.bagVersion.textContent = String(state.bagVersion);

    if (state.bag.length === 0) {
      const empty = document.createElement("p");
      empty.className = "bag-empty";
      empty.textContent = "Your bag is empty.";
      this.el.bagItems.replaceChildren(empty);
      return;
    }

    const rows = [];
    for (const line of state.bag) {
      const row = document.createElement("div");
      row.className = "bag-row";

      const head = document.createElement("div");
      head.className = "bag-row-head";
      const label = document.createElement("span");
      label.textContent = `${line.name} (${line.size})`;
      const lineTotal = document.createElement("span");
      lineTotal.textContent = line.lineTotalFormatted;
      head.append(label, lineTotal);

      const actions = document.createElement("div");
      actions.className = "bag-row-actions";

      const qtyInput = document.createElement("input");
      qtyInput.type = "number";
      qtyInput.min = "0";
      qtyInput.max = String(BoutiqueData.MAX_LINE_QTY);
      qtyInput.value = String(line.quantity);
      qtyInput.setAttribute("aria-label", `Quantity for ${line.name} size ${line.size}`);

      const updateBtn = document.createElement("button");
      updateBtn.type = "button";
      updateBtn.className = "secondary-btn";
      updateBtn.textContent = "Update";
      updateBtn.addEventListener("click", () => {
        const qty = Number.parseInt(qtyInput.value, 10);
        const res = this.setBagQuantities({
          lines: [{ itemId: line.itemId, size: line.size, quantity: Number.isNaN(qty) ? -1 : qty }],
        });
        if (!res.ok) {
          qtyInput.focus();
        }
      });

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "secondary-btn";
      removeBtn.textContent = "Remove";
      removeBtn.addEventListener("click", () => {
        this.setBagQuantities({
          lines: [{ itemId: line.itemId, size: line.size, quantity: 0 }],
        });
      });

      actions.append(qtyInput, updateBtn, removeBtn);
      row.append(head, actions);
      rows.push(row);
    }

    this.el.bagItems.replaceChildren(...rows);
  }

  /**
   * Compute and render the live checkout quote breakdown.
   */
  renderTotals() {
    const fulfillment = this.el.fulfillment.value === "courier" ? "courier" : "pickup";
    const zoneId = this.el.zone.value || "";
    const totals = this.store.computeTotals(fulfillment, zoneId);
    this.el.checkoutSubtotal.textContent = totals.subtotalFormatted;
    this.el.checkoutDispatch.textContent = totals.dispatchFeeFormatted;
    this.el.checkoutFragile.textContent = totals.fragileFeeFormatted;
    this.el.checkoutTotal.textContent = totals.totalFormatted;
  }

  /**
   * Render a safe confirmation card into #order-confirmation without PII.
   *
   * :param order: Safe order summary returned by placeOrder().
   */
  renderOrderConfirmation(order) {
    const title = document.createElement("h3");
    title.textContent = `Order ${order.code} confirmed`;
    const meta = document.createElement("p");
    meta.textContent = `${order.firstName} ${order.lastName} · ${order.createdDateFormatted} · ${order.fulfillment === "courier" ? `Courier (${order.zoneLabel})` : "Atelier pickup"} · Total ${order.totalFormatted}`;
    const list = document.createElement("ul");
    for (const line of order.summaryLines) {
      const li = document.createElement("li");
      li.textContent = line;
      list.append(li);
    }
    this.el.orderConfirmation.replaceChildren(title, meta, list);
    this.el.orderConfirmation.hidden = false;
  }

  /**
   * Handle manual #checkout-form submit: validate, setCustomValidity, focus invalid field,
   * or place order and reset form back to defaults.
   */
  handleCheckoutSubmit() {
    const fieldMap = {
      firstName: this.el.firstName,
      lastName: this.el.lastName,
      email: this.el.email,
      phone: this.el.phone,
      fulfillment: this.el.fulfillment,
      zone: this.el.zone,
      address: this.el.address,
      notes: this.el.notes,
    };
    for (const fieldEl of Object.values(fieldMap)) {
      fieldEl.setCustomValidity("");
    }

    const fulfillment = this.el.fulfillment.value === "courier" ? "courier" : "pickup";
    const zone = this.el.zone.value || "";
    const totals = this.store.computeTotals(fulfillment, zone);

    const result = this.placeOrder({
      firstName: this.el.firstName.value,
      lastName: this.el.lastName.value,
      email: this.el.email.value,
      phone: this.el.phone.value,
      fulfillment,
      zone,
      address: this.el.address.value,
      notes: this.el.notes.value,
      expectedVersion: this.store.bagVersion,
      expectedTotalCents: totals.totalCents,
    });

    if (!result.ok) {
      let firstInvalid = null;
      for (const [name, message] of Object.entries(result.errors || {})) {
        const target = fieldMap[name];
        if (target) {
          target.setCustomValidity(message);
          if (!firstInvalid) {
            firstInvalid = target;
          }
        }
      }
      this.el.checkoutForm.reportValidity?.();
      if (firstInvalid) {
        firstInvalid.focus();
      }
      return;
    }

    this.el.checkoutForm.reset();
    if (!this.el.fulfillment.value) {
      this.el.fulfillment.value = "pickup";
    }
    this.syncFulfillmentVisibility();
    this.renderTotals();
  }

  /**
   * Handle manual #lookup-form submit: look up order and render result or show error.
   */
  handleLookupSubmit() {
    BoutiquePage.clearSlot(this.el.lookupError);
    this.el.lookupCode.setCustomValidity("");
    this.el.lookupLastName.setCustomValidity("");

    const result = this.lookUpOrder({
      code: this.el.lookupCode.value,
      lastName: this.el.lookupLastName.value,
    });

    if (!result.ok) {
      this.el.lookupResult.replaceChildren();
      this.el.lookupResult.hidden = true;
      BoutiquePage.showSlot(this.el.lookupError, result.reason);
      const target = result.field === "lastName" ? this.el.lookupLastName : this.el.lookupCode;
      target.setCustomValidity(result.reason);
      this.el.lookupForm.reportValidity?.();
      target.focus();
      return;
    }

    const order = result.order;
    const title = document.createElement("h3");
    title.textContent = `Order ${order.code} — ${order.status}`;
    const summary = document.createElement("p");
    summary.textContent = `${order.firstName} ${order.lastName} · ${order.createdDateFormatted} · ${order.fulfillment === "courier" ? `Courier (${order.zoneLabel})` : "Atelier pickup"} · Total ${order.totalFormatted}`;
    const list = document.createElement("ul");
    for (const line of order.summaryLines) {
      const li = document.createElement("li");
      li.textContent = line;
      list.append(li);
    }
    this.el.lookupResult.replaceChildren(title, summary, list);
    this.el.lookupResult.hidden = false;
  }
}

/**
 * Public application singleton holder exported for site-actions.js and site.js.
 */
export class App {
  static page = null;
  static factsIn = factsIn;

  /**
   * Initialize the singleton BoutiquePage when running on index.html (or its StubDocument).
   *
   * :return: Initialized BoutiquePage instance or null when page elements are absent.
   */
  static init() {
    if (App.page) {
      return App.page;
    }
    if (typeof document === "undefined") {
      return null;
    }
    if (document.knownIds instanceof Set && (!document.knownIds.has("catalog-list") || !document.knownIds.has("checkout-form"))) {
      return null;
    }
    if (!document.getElementById("catalog-list") || !document.getElementById("checkout-form")) {
      return null;
    }
    App.page = new BoutiquePage();
    return App.page;
  }
}

App.init();
