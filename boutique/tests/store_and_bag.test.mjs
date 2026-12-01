import assert from "node:assert/strict";
import test from "node:test";
import { BoutiqueData } from "../js/site-data.js";
import { BoutiqueClock, BoutiqueStore } from "../js/site-store.js";

test("BoutiqueData defines frozen catalog of 6 items, zones, fees, and seeded orders without PII", () => {
  assert.equal(Object.isFrozen(BoutiqueData.CATALOG), true);
  assert.equal(BoutiqueData.CATALOG.length, 6);
  for (const item of BoutiqueData.CATALOG) {
    assert.equal(Object.isFrozen(item), true);
    assert.equal(Object.isFrozen(item.sizes), true);
  }

  const registon = BoutiqueData.findItem("registon-boots");
  assert.equal(registon.priceCents, 14500);
  assert.equal(registon.priceFormatted, "$145.00");
  assert.equal(registon.weightKg, 1.4);
  assert.equal(registon.fragile, false);
  assert.deepEqual(registon.sizes, { "39": 3, "40": 4, "41": 2, "42": 0, "43": 2 });

  const lagan = BoutiqueData.findItem("lagan-tea-set");
  assert.equal(lagan.priceCents, 9600);
  assert.equal(lagan.weightKg, 3.2);
  assert.equal(lagan.fragile, true);
  assert.deepEqual(lagan.sizes, { "one-size": 3 });

  assert.equal(BoutiqueData.FRAGILE_CRATE_FEE_CENTS, 400);
  assert.equal(BoutiqueData.MAX_LINE_QTY, 20);
  assert.equal(BoutiqueData.ZONES.length, 4);
  assert.deepEqual(
    BoutiqueData.ZONES.map((z) => [z.id, z.dispatchFeeCents]),
    [
      ["old-city", 600],
      ["city-center", 800],
      ["airport-rail", 1200],
      ["samarkand-suburbs", 1500],
    ],
  );

  assert.equal(BoutiqueData.SEEDED_ORDERS.length, 2);
  for (const seed of BoutiqueData.SEEDED_ORDERS) {
    assert.equal(Object.hasOwn(seed, "email"), false);
    assert.equal(Object.hasOwn(seed, "phone"), false);
    assert.equal(Object.hasOwn(seed, "address"), false);
    assert.equal(Object.hasOwn(seed, "notes"), false);
  }
});

test("BoutiqueClock supports fixedToday, addDays across month/year boundaries, and weekday formatting", () => {
  const previous = BoutiqueClock.fixedToday;
  try {
    BoutiqueClock.fixedToday = "2026-11-11";
    assert.equal(BoutiqueClock.today(), "2026-11-11");
    assert.equal(BoutiqueClock.format("2026-11-11"), "Wed, Nov 11, 2026");
    assert.equal(BoutiqueClock.addDays("2026-11-11", -1), "2026-11-10");
    assert.equal(BoutiqueClock.format("2026-11-10"), "Tue, Nov 10, 2026");
    assert.equal(BoutiqueClock.addDays("2026-12-30", 3), "2027-01-02");
  } finally {
    BoutiqueClock.fixedToday = previous;
  }
});

test("checkItemQuote computes pickup vs courier totals, fragile crate fee, and refuses bad inputs without mutating state", () => {
  BoutiqueClock.fixedToday = "2026-11-11";
  const store = new BoutiqueStore();
  const before = store.getState();

  // Pickup quote on non-fragile boots
  const pickupQuote = store.checkItemQuote({
    itemId: "registon-boots",
    size: "41",
    quantity: 2,
    fulfillment: "pickup",
  });
  assert.equal(pickupQuote.ok, true);
  assert.equal(pickupQuote.subtotalCents, 29000);
  assert.equal(pickupQuote.dispatchFeeCents, 0);
  assert.equal(pickupQuote.fragileFeeCents, 0);
  assert.equal(pickupQuote.totalCents, 29000);
  assert.equal(pickupQuote.totalFormatted, "$290.00");
  assert.equal(pickupQuote.totalWeightKg, 2.8);

  // Courier quote on fragile ceramics adds dispatch + $4.00 crate fee
  const courierFragile = store.checkItemQuote({
    itemId: "lagan-tea-set",
    size: "one-size",
    quantity: 1,
    fulfillment: "courier",
    zone: "city-center",
  });
  assert.equal(courierFragile.ok, true);
  assert.equal(courierFragile.subtotalCents, 9600);
  assert.equal(courierFragile.dispatchFeeCents, 800);
  assert.equal(courierFragile.fragileFeeCents, 400);
  assert.equal(courierFragile.totalCents, 10800);
  assert.equal(courierFragile.totalFormatted, "$108.00");

  // Pickup quote on fragile ceramics has $0 dispatch and $0 crate fee
  const pickupFragile = store.checkItemQuote({
    itemId: "rishton-bowl-pair",
    size: "one-size",
    quantity: 2,
    fulfillment: "pickup",
  });
  assert.equal(pickupFragile.ok, true);
  assert.equal(pickupFragile.fragileFeeCents, 0);
  assert.equal(pickupFragile.totalCents, 11600);

  // Refusals: out-of-stock size 42, wrong size, excess qty, unknown item, bad courier zone
  const outOfStock = store.checkItemQuote({ itemId: "registon-boots", size: "42", quantity: 1 });
  assert.equal(outOfStock.ok, false);
  assert.equal(outOfStock.field, "size");

  const wrongSize = store.checkItemQuote({ itemId: "registon-boots", size: "44", quantity: 1 });
  assert.equal(wrongSize.ok, false);
  assert.equal(wrongSize.field, "size");

  const tooMany = store.checkItemQuote({ itemId: "registon-boots", size: "41", quantity: 3 });
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.field, "quantity");

  const badZone = store.checkItemQuote({
    itemId: "chorsu-boots",
    size: "39",
    quantity: 1,
    fulfillment: "courier",
    zone: "nowhere",
  });
  assert.equal(badZone.ok, false);
  assert.equal(badZone.field, "zone");

  assert.deepEqual(store.getState(), before);
});

test("addToBag increments bagVersion, enforces cumulative stock per item+size, and rejects out-of-stock size 42", () => {
  BoutiqueClock.fixedToday = "2026-11-11";
  const store = new BoutiqueStore();

  const outOfStock = store.addToBag({ itemId: "registon-boots", size: "42", quantity: 1 });
  assert.equal(outOfStock.ok, false);
  assert.equal(store.getState().bagVersion, 0);
  assert.equal(store.getState().bag.length, 0);

  const firstAdd = store.addToBag({ itemId: "registon-boots", size: "41", quantity: 1 });
  assert.equal(firstAdd.ok, true);
  assert.equal(firstAdd.bagVersion, 1);
  assert.equal(firstAdd.bagCount, 1);
  assert.equal(firstAdd.bagSubtotalCents, 14500);

  // Stock for size 41 is 2; adding 2 more would be 3 > 2 -> refuse without mutating bagVersion
  const overLimit = store.addToBag({ itemId: "registon-boots", size: "41", quantity: 2 });
  assert.equal(overLimit.ok, false);
  assert.equal(overLimit.field, "quantity");
  assert.equal(store.getState().bagVersion, 1);
  assert.equal(store.getState().bagCount, 1);

  // Adding 1 more reaches exact stock boundary 2 -> succeeds
  const secondAdd = store.addToBag({ itemId: "registon-boots", size: "41", quantity: 1 });
  assert.equal(secondAdd.ok, true);
  assert.equal(secondAdd.bagVersion, 2);
  assert.equal(secondAdd.bagCount, 2);
  assert.equal(secondAdd.bagSubtotalCents, 29000);
});

test("setBagQuantities pre-validates every line, rejects duplicates atomically, and removes lines set to 0", () => {
  BoutiqueClock.fixedToday = "2026-11-11";
  const store = new BoutiqueStore();
  store.addToBag({ itemId: "chorsu-boots", size: "39", quantity: 2 });
  store.addToBag({ itemId: "ikat-chapan", size: "M", quantity: 1 });
  const before = store.getState();

  // Duplicate (itemId, size) pair rejected atomically even if first line was valid
  const dup = store.setBagQuantities({
    lines: [
      { itemId: "chorsu-boots", size: "39", quantity: 1 },
      { itemId: "chorsu-boots", size: "39", quantity: 3 },
    ],
  });
  assert.equal(dup.ok, false);
  assert.equal(dup.field, "lines");
  assert.deepEqual(store.getState(), before);

  // One valid line + one over-stock line -> nothing changes
  const partialBad = store.setBagQuantities({
    lines: [
      { itemId: "chorsu-boots", size: "39", quantity: 1 },
      { itemId: "ikat-chapan", size: "M", quantity: 99 },
    ],
  });
  assert.equal(partialBad.ok, false);
  assert.deepEqual(store.getState(), before);

  // Valid update: set chorsu-boots to 0 (removes it) and ikat-chapan to 2, plus add suzan-jacket
  const updated = store.setBagQuantities({
    lines: [
      { itemId: "chorsu-boots", size: "39", quantity: 0 },
      { itemId: "ikat-chapan", size: "M", quantity: 2 },
      { itemId: "suzan-jacket", size: "S", quantity: 1 },
    ],
  });
  assert.equal(updated.ok, true);
  assert.equal(updated.bagVersion, before.bagVersion + 1);
  assert.equal(updated.bag.length, 2);
  assert.equal(updated.bagCount, 3);
  assert.equal(updated.bagSubtotalCents, 22000 * 2 + 16500);
  assert.equal(updated.bagTotalWeightKg, 0.9 * 2 + 0.8);
});
