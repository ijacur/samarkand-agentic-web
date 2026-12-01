/**
 * Static rates, zones, service tiers, time windows, limits, and seeded demo
 * shipments for Samarkand Express Courier.
 *
 * All monetary amounts are whole US cents. Seeded shipments contain zero PII
 * (no phone numbers, street addresses, or free-text notes).
 */
export class CourierData {
  /** Samarkand courier zones with base fee (up to 2.0 kg) and per-kg overage in cents. */
  static ZONES = [
    {
      id: "old-city",
      name: "Old City & Registon",
      baseCents: 500,
      perKgOver2Cents: 150,
      summary: "Historic center around Registon Square, Bibi-Khanym, and Siab Bazaar.",
    },
    {
      id: "city-center",
      name: "New Center & Boulevard",
      baseCents: 650,
      perKgOver2Cents: 175,
      summary: "University Boulevard, Navoi Park, and modern downtown districts.",
    },
    {
      id: "airport-rail",
      name: "Airport & Rail Terminal",
      baseCents: 950,
      perKgOver2Cents: 225,
      summary: "Samarkand International Airport (SKD) and Samarkand Railway Station.",
    },
    {
      id: "samarkand-suburbs",
      name: "Samarkand Suburbs & Urgut Road",
      baseCents: 1300,
      perKgOver2Cents: 275,
      summary: "Outer residential mahallas, industrial parks, and the Urgut Road corridor.",
    },
  ];

  /** Available delivery service tiers. */
  static SERVICE_TIERS = [
    {
      id: "standard",
      name: "Standard Courier",
      expressFeeCents: 0,
      description: "Scheduled window pickup and delivery across Samarkand.",
    },
    {
      id: "express",
      name: "Express Priority",
      expressFeeCents: 450,
      description: "Direct priority courier dispatch within the selected window.",
    },
  ];

  /** Daily courier pickup windows. */
  static TIME_WINDOWS = ["09:00-12:00", "13:00-17:00", "18:00-21:00"];

  /** Minimum allowed parcel weight in kilograms. */
  static MIN_WEIGHT_KG = 0.1;

  /** Maximum allowed parcel weight in kilograms. */
  static MAX_WEIGHT_KG = 30.0;

  /** Weight included in the zone base rate before per-kg surcharges apply. */
  static INCLUDED_KG = 2.0;

  /** Weekend (Saturday/Sunday) pickup surcharge in cents. */
  static WEEKEND_FEE_CENTS = 300;

  /** Fragile parcel handling surcharge in cents. */
  static FRAGILE_FEE_CENTS = 350;

  /** Same-day cancellation fee in cents (capped at shipment fee). */
  static SAME_DAY_CANCEL_FEE_CENTS = 500;

  /** Maximum days ahead online pickup scheduling is allowed. */
  static MAX_BOOK_AHEAD_DAYS = 14;

  /** Maximum scheduled shipments permitted per pickup window on any single date. */
  static MAX_SLOTS_PER_WINDOW = 4;

  /**
   * Synthetic demo shipments dated relative to today.
   * Contains zero phone numbers, street addresses, or notes.
   */
  static SEEDED_SHIPMENTS = [
    {
      code: "SM-2041",
      senderFirstName: "Rustam",
      senderLastName: "Tursunov",
      zone: "city-center",
      serviceTier: "express",
      dateOffset: 2,
      timeWindow: "09:00-12:00",
      weightKg: 3.2,
      fragile: true,
      status: "scheduled",
    },
    {
      code: "SM-6198",
      senderFirstName: "Zarina",
      senderLastName: "Nazarova",
      zone: "old-city",
      serviceTier: "standard",
      dateOffset: 0,
      timeWindow: "13:00-17:00",
      weightKg: 1.5,
      fragile: false,
      status: "scheduled",
    },
    {
      code: "SM-9004",
      senderFirstName: "Bobur",
      senderLastName: "Alimov",
      zone: "airport-rail",
      serviceTier: "standard",
      dateOffset: 4,
      timeWindow: "18:00-21:00",
      weightKg: 5.0,
      fragile: false,
      status: "cancelled",
    },
  ];

  /** Element IDs on index.html that hold public page facts and partner links. */
  static FACT_IDS = {
    demo: "demo-note",
    rates: "rates-note",
    cancel: "cancel-note",
    packaging: "packaging-note",
    contact: "contact-line",
    hours: "hours-line",
    boutiquePartner: "boutique-partner-note",
  };

  /**
   * Look up a zone object by id.
   *
   * :param id: Zone identifier.
   * :return: Matching zone or null.
   */
  static findZone(id) {
    for (const zone of CourierData.ZONES) {
      if (zone.id === id) return zone;
    }
    return null;
  }

  /**
   * Look up a service tier object by id.
   *
   * :param id: Service tier identifier.
   * :return: Matching tier or null.
   */
  static findTier(id) {
    for (const tier of CourierData.SERVICE_TIERS) {
      if (tier.id === id) return tier;
    }
    return null;
  }

  /**
   * Return all valid zone IDs in catalog order.
   *
   * :return: List of zone IDs.
   */
  static zoneIds() {
    return CourierData.ZONES.map((zone) => zone.id);
  }

  /**
   * Return all valid service tier IDs in catalog order.
   *
   * :return: List of tier IDs.
   */
  static tierIds() {
    return CourierData.SERVICE_TIERS.map((tier) => tier.id);
  }

  /**
   * Format an integer cent amount as US dollars (e.g., 1800 -> "$18.00").
   *
   * :param cents: Non-negative whole cents.
   * :return: Formatted money string.
   */
  static money(cents) {
    const safe = Math.max(0, Math.round(Number(cents) || 0));
    return `$${(safe / 100).toFixed(2)}`;
  }

  /**
   * Collapse runs of whitespace into single spaces.
   *
   * :param text: Raw text.
   * :return: Trimmed single-line string.
   */
  static oneLine(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  /**
   * Extract public page facts and anchor hrefs from a live or parsed index.html document.
   *
   * :param doc: Document or StubDocument representing index.html.
   * :return: Map of topic name to { text, links }.
   */
  static factsIn(doc) {
    const facts = {};
    for (const [topic, id] of Object.entries(CourierData.FACT_IDS)) {
      const element = doc.getElementById(id);
      const links = [];
      for (const link of element.querySelectorAll("a")) {
        links.push({
          text: CourierData.oneLine(link.textContent),
          href: link.href || link.getAttribute?.("href") || "",
        });
      }
      facts[topic] = {
        text: CourierData.oneLine(element.textContent),
        links,
      };
    }
    return facts;
  }
}
