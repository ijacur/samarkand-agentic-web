/**
 * Static catalog, courier zones, fees, and seeded synthetic orders for
 * Registon Craft & Footwear.
 */
export class BoutiqueData {
  static FRAGILE_CRATE_FEE_CENTS = 400;
  static MAX_LINE_QTY = 20;

  /**
   * Format an integer cent amount as a USD price string (for example, "$145.00").
   *
   * :param cents: Non-negative integer amount in cents.
   * :return: Formatted price string.
   */
  static formatCents(cents) {
    const amount = Number.isInteger(cents) ? cents : 0;
    return `$${(amount / 100).toFixed(2)}`;
  }

  /**
   * Recursively freeze an object tree so catalog constants cannot be mutated.
   *
   * :param value: Object or array to freeze.
   * :return: The frozen value.
   */
  static deepFreeze(value) {
    if (value && typeof value === "object") {
      Object.freeze(value);
      for (const child of Object.values(value)) {
        BoutiqueData.deepFreeze(child);
      }
    }
    return value;
  }

  static CATEGORIES = Object.freeze(["footwear", "apparel", "ceramics"]);

  static CATALOG = BoutiqueData.deepFreeze([
    {
      id: "registon-boots",
      name: "Registon Leather Ankle Boots",
      category: "footwear",
      priceCents: 14500,
      priceFormatted: "$145.00",
      weightKg: 1.4,
      fragile: false,
      sizes: { "39": 3, "40": 4, "41": 2, "42": 0, "43": 2 },
      description: "Hand-welted calfskin ankle boots lined with soft cotton twill.",
    },
    {
      id: "chorsu-boots",
      name: "Chorsu Suede Desert Boots",
      category: "footwear",
      priceCents: 11800,
      priceFormatted: "$118.00",
      weightKg: 1.1,
      fragile: false,
      sizes: { "38": 4, "39": 5, "40": 3, "41": 4, "42": 3 },
      description: "Lightweight walnut suede desert boots with crepe soles.",
    },
    {
      id: "ikat-chapan",
      name: "Handwoven Silk Ikat Chapan",
      category: "apparel",
      priceCents: 22000,
      priceFormatted: "$220.00",
      weightKg: 0.9,
      fragile: false,
      sizes: { S: 2, M: 3, L: 2, XL: 1 },
      description: "Quilted Margilan silk-cotton abrbandi coat finished by Samarkand tailors.",
    },
    {
      id: "suzan-jacket",
      name: "Suzani Embroidered Linen Jacket",
      category: "apparel",
      priceCents: 16500,
      priceFormatted: "$165.00",
      weightKg: 0.8,
      fragile: false,
      sizes: { S: 3, M: 2, L: 4 },
      description: "Washed natural linen jacket with chain-stitch pomegranate motifs.",
    },
    {
      id: "lagan-tea-set",
      name: "Samarkand Lagan & Tea Set",
      category: "ceramics",
      priceCents: 9600,
      priceFormatted: "$96.00",
      weightKg: 3.2,
      fragile: true,
      sizes: { "one-size": 3 },
      description: "Hand-painted cobalt lagan platter with teapot and four piala cups.",
    },
    {
      id: "rishton-bowl-pair",
      name: "Rishton Glazed Bowl Pair",
      category: "ceramics",
      priceCents: 5800,
      priceFormatted: "$58.00",
      weightKg: 1.5,
      fragile: true,
      sizes: { "one-size": 5 },
      description: "Pair of alkaline-glazed turquoise serving bowls fired in small batches.",
    },
  ]);

  static ZONES = BoutiqueData.deepFreeze([
    {
      id: "old-city",
      label: "Old City (Registon & Siab)",
      dispatchFeeCents: 600,
      dispatchFeeFormatted: "$6.00",
    },
    {
      id: "city-center",
      label: "City Center (University Blvd)",
      dispatchFeeCents: 800,
      dispatchFeeFormatted: "$8.00",
    },
    {
      id: "airport-rail",
      label: "Airport & Rail Station",
      dispatchFeeCents: 1200,
      dispatchFeeFormatted: "$12.00",
    },
    {
      id: "samarkand-suburbs",
      label: "Samarkand Suburbs",
      dispatchFeeCents: 1500,
      dispatchFeeFormatted: "$15.00",
    },
  ]);

  static SEEDED_ORDERS = BoutiqueData.deepFreeze([
    {
      code: "RC-4812",
      firstName: "Dilshod",
      lastName: "Karimov",
      status: "ready-for-pickup",
      fulfillment: "pickup",
      zone: null,
      zoneLabel: null,
      items: [
        {
          itemId: "registon-boots",
          name: "Registon Leather Ankle Boots",
          size: "41",
          quantity: 1,
          unitPriceCents: 14500,
          unitPriceFormatted: "$145.00",
          lineTotalCents: 14500,
          lineTotalFormatted: "$145.00",
          weightKg: 1.4,
          lineWeightKg: 1.4,
          fragile: false,
        },
      ],
      subtotalCents: 14500,
      subtotalFormatted: "$145.00",
      dispatchFeeCents: 0,
      dispatchFeeFormatted: "$0.00",
      fragileFeeCents: 0,
      fragileFeeFormatted: "$0.00",
      totalCents: 14500,
      totalFormatted: "$145.00",
      totalWeightKg: 1.4,
      hasFragile: false,
      daysAgo: 1,
    },
    {
      code: "RC-7390",
      firstName: "Malika",
      lastName: "Azizova",
      status: "packed",
      fulfillment: "courier",
      zone: "city-center",
      zoneLabel: "City Center (University Blvd)",
      items: [
        {
          itemId: "lagan-tea-set",
          name: "Samarkand Lagan & Tea Set",
          size: "one-size",
          quantity: 1,
          unitPriceCents: 9600,
          unitPriceFormatted: "$96.00",
          lineTotalCents: 9600,
          lineTotalFormatted: "$96.00",
          weightKg: 3.2,
          lineWeightKg: 3.2,
          fragile: true,
        },
      ],
      subtotalCents: 9600,
      subtotalFormatted: "$96.00",
      dispatchFeeCents: 800,
      dispatchFeeFormatted: "$8.00",
      fragileFeeCents: 400,
      fragileFeeFormatted: "$4.00",
      totalCents: 10800,
      totalFormatted: "$108.00",
      totalWeightKg: 3.2,
      hasFragile: true,
      daysAgo: 0,
    },
  ]);

  /**
   * Look up a catalog item by id.
   *
   * :param itemId: Catalog item id.
   * :return: Frozen item object or null.
   */
  static findItem(itemId) {
    return BoutiqueData.CATALOG.find((item) => item.id === itemId) || null;
  }

  /**
   * Look up a courier zone by id.
   *
   * :param zoneId: Courier zone id.
   * :return: Frozen zone object or null.
   */
  static findZone(zoneId) {
    return BoutiqueData.ZONES.find((zone) => zone.id === zoneId) || null;
  }

  /**
   * Return the ordered list of catalog item IDs.
   *
   * :return: Array of item IDs.
   */
  static catalogIds() {
    return BoutiqueData.CATALOG.map((item) => item.id);
  }

  /**
   * Return the ordered list of courier zone IDs.
   *
   * :return: Array of zone IDs.
   */
  static zoneIds() {
    return BoutiqueData.ZONES.map((zone) => zone.id);
  }
}
