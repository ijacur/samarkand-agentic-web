import assert from "node:assert/strict";
import test from "node:test";
import { BoutiqueClock, BoutiqueStore } from "../js/site-store.js";

function validOrderArgs(store, overrides = {}) {
  const state = store.getState();
  return {
    firstName: "Dilnoza",
    lastName: "Rakhimova",
    email: "dilnoza@example.com",
    phone: "+998 90 123-45-67",
    fulfillment: "pickup",
    zone: "",
    address: "",
    notes: "Please wrap carefully.",
    expectedVersion: state.bagVersion,
    expectedTotalCents: state.bagSubtotalCents,
    ...overrides,
  };
}

test("checkOrder enforces every validation rule and boundary without mutating state", () => {
  BoutiqueClock.fixedToday = "2026-11-11";
  const store = new BoutiqueStore();

  // Empty bag refused
  const emptyRes = store.checkOrder(validOrderArgs(store));
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.field, "bag");

  store.addToBag({ itemId: "lagan-tea-set", size: "one-size", quantity: 1 });
  store.addToBag({ itemId: "chorsu-boots", size: "40", quantity: 1 });
  const before = store.getState();

  // Courier order totals: lagan ($96) + chorsu ($118) + airport-rail ($12) + fragile ($4) = $230 (23000)
  const expectedCourierTotal = 9600 + 11800 + 1200 + 400;
  const courierValid = store.checkOrder(validOrderArgs(store, {
    fulfillment: "courier",
    zone: "airport-rail",
    address: "14 Amir Temur St, Apt 4",
    expectedTotalCents: expectedCourierTotal,
  }));
  assert.equal(courierValid.ok, true);
  assert.equal(courierValid.totals.totalCents, 23000);
  assert.equal(courierValid.totals.totalFormatted, "$230.00");
  assert.equal(courierValid.totals.dispatchFeeCents, 1200);
  assert.equal(courierValid.totals.fragileFeeCents, 400);
  assert.equal(courierValid.totals.totalWeightKg, 4.3);

  // Version mismatch (v - 1 and v + 1)
  assert.equal(store.checkOrder(validOrderArgs(store, { expectedVersion: before.bagVersion - 1 })).field, "expectedVersion");
  assert.equal(store.checkOrder(validOrderArgs(store, { expectedVersion: before.bagVersion + 1 })).field, "expectedVersion");

  // Expected total mismatch
  assert.equal(
    store.checkOrder(validOrderArgs(store, { expectedTotalCents: before.bagSubtotalCents + 100 })).field,
    "expectedTotalCents",
  );

  // Field boundary tests: min valid & max valid lengths
  const max60 = "A".repeat(60);
  const max120 = `${"a".repeat(108)}@example.com`;
  assert.equal(max120.length, 120);
  const max25Phone = "1234567890123456789012345";
  const max300 = "B".repeat(300);
  const atMax = store.checkOrder(validOrderArgs(store, {
    firstName: max60,
    lastName: max60,
    email: max120,
    phone: max25Phone,
    fulfillment: "courier",
    zone: "old-city",
    address: max300,
    notes: max300,
    expectedTotalCents: 9600 + 11800 + 600 + 400,
  }));
  assert.equal(atMax.ok, true);

  const minPhone7 = "1234567";
  const minAddress5 = "12345";
  const atMin = store.checkOrder(validOrderArgs(store, {
    firstName: "A",
    lastName: "B",
    email: "a@b.co",
    phone: minPhone7,
    fulfillment: "courier",
    zone: "old-city",
    address: minAddress5,
    notes: "",
    expectedTotalCents: 9600 + 11800 + 600 + 400,
  }));
  assert.equal(atMin.ok, true);

  // Refusals one per rule
  assert.equal(store.checkOrder(validOrderArgs(store, { firstName: "   " })).field, "firstName");
  assert.equal(store.checkOrder(validOrderArgs(store, { firstName: "A".repeat(61) })).field, "firstName");
  assert.equal(store.checkOrder(validOrderArgs(store, { lastName: "" })).field, "lastName");
  assert.equal(store.checkOrder(validOrderArgs(store, { lastName: "B".repeat(61) })).field, "lastName");
  assert.equal(store.checkOrder(validOrderArgs(store, { email: "not-an-email" })).field, "email");
  assert.equal(store.checkOrder(validOrderArgs(store, { email: `${"a".repeat(110)}@example.com` })).field, "email");
  assert.equal(store.checkOrder(validOrderArgs(store, { phone: "123456" })).field, "phone");
  assert.equal(store.checkOrder(validOrderArgs(store, { phone: "1234567x" })).field, "phone");
  assert.equal(store.checkOrder(validOrderArgs(store, { phone: "1".repeat(26) })).field, "phone");
  assert.equal(store.checkOrder(validOrderArgs(store, { fulfillment: "drone" })).field, "fulfillment");
  assert.equal(store.checkOrder(validOrderArgs(store, { fulfillment: "courier", zone: "bad", address: "12345", expectedTotalCents: 21400 })).field, "zone");
  assert.equal(store.checkOrder(validOrderArgs(store, { fulfillment: "courier", zone: "old-city", address: "1234", expectedTotalCents: 22400 })).field, "address");
  assert.equal(store.checkOrder(validOrderArgs(store, { fulfillment: "courier", zone: "old-city", address: "C".repeat(301), expectedTotalCents: 22400 })).field, "address");
  assert.equal(store.checkOrder(validOrderArgs(store, { notes: "N".repeat(301) })).field, "notes");

  assert.deepEqual(store.getState(), before);
});

test("placeOrder decrements stock, clears bag, omits PII from public summaries, and enables exact lookup", () => {
  BoutiqueClock.fixedToday = "2026-11-11";
  const store = new BoutiqueStore();
  store.addToBag({ itemId: "lagan-tea-set", size: "one-size", quantity: 2 });

  const stateBefore = store.getState();
  const placed = store.placeOrder({
    firstName: "  Jasmin  ",
    lastName: "  Tursunova ",
    email: "jasmin.secret@example.com",
    phone: "+998 91 555-77-99",
    fulfillment: "courier",
    zone: "samarkand-suburbs",
    address: "42 Dustlik St, Samarkand",
    notes: "Call gatehouse on arrival",
    expectedVersion: stateBefore.bagVersion,
    expectedTotalCents: 9600 * 2 + 1500 + 400,
  });

  assert.equal(placed.ok, true);
  assert.match(placed.order.code, /^RC-\d+$/);
  assert.equal(placed.order.totalCents, 21100);
  assert.equal(placed.order.totalFormatted, "$211.00");
  assert.equal(placed.order.createdDate, "2026-11-11");
  assert.equal(placed.order.createdDateFormatted, "Wed, Nov 11, 2026");

  // Stock decremented from 3 to 1; bag emptied and version incremented
  const stateAfter = store.getState();
  const laganAfter = stateAfter.catalog.find((i) => i.id === "lagan-tea-set");
  assert.equal(laganAfter.sizes["one-size"], 1);
  assert.equal(stateAfter.bag.length, 0);
  assert.equal(stateAfter.bagVersion, stateBefore.bagVersion + 1);

  // Zero PII in getState / placed receipt / lookup result
  const publicJson = JSON.stringify([stateAfter, placed]);
  for (const pii of ["jasmin.secret@example.com", "+998 91 555-77-99", "42 Dustlik St", "Call gatehouse on arrival"]) {
    assert.equal(publicJson.includes(pii), false);
  }

  // Exact lookup matches case-insensitively with surrounding spaces
  const found = store.lookUpOrder({ code: ` ${placed.order.code.toLowerCase()} `, lastName: " TURSUNOVA " });
  assert.equal(found.ok, true);
  assert.equal(found.order.code, placed.order.code);
  assert.equal(found.order.totalCents, 21100);
  const lookupJson = JSON.stringify(found);
  for (const pii of ["jasmin.secret@example.com", "+998 91 555-77-99", "42 Dustlik St", "Call gatehouse on arrival"]) {
    assert.equal(lookupJson.includes(pii), false);
  }
});

test("lookUpOrder finds seeded orders with exact trimmed match and refuses prefixes or near misses", () => {
  BoutiqueClock.fixedToday = "2026-11-11";
  const store = new BoutiqueStore();

  const rc4812 = store.lookUpOrder({ code: "rc-4812", lastName: " karimov " });
  assert.equal(rc4812.ok, true);
  assert.equal(rc4812.order.code, "RC-4812");
  assert.equal(rc4812.order.status, "ready-for-pickup");
  assert.equal(rc4812.order.totalCents, 14500);
  assert.equal(rc4812.order.createdDate, "2026-11-10");
  assert.equal(rc4812.order.createdDateFormatted, "Tue, Nov 10, 2026");

  const rc7390 = store.lookUpOrder({ code: "RC-7390", lastName: "Azizova" });
  assert.equal(rc7390.ok, true);
  assert.equal(rc7390.order.totalCents, 10800);
  assert.equal(rc7390.order.dispatchFeeCents, 800);
  assert.equal(rc7390.order.fragileFeeCents, 400);
  assert.equal(rc7390.order.createdDate, "2026-11-11");

  // Near misses & prefixes refused with identical generic message
  const prefixLast = store.lookUpOrder({ code: "RC-4812", lastName: "Karim" });
  const prefixCode = store.lookUpOrder({ code: "RC-481", lastName: "Karimov" });
  const wrongLast = store.lookUpOrder({ code: "RC-4812", lastName: "Azizova" });
  assert.equal(prefixLast.ok, false);
  assert.equal(prefixCode.ok, false);
  assert.equal(wrongLast.ok, false);
  assert.equal(prefixLast.reason, wrongLast.reason);
  assert.equal(prefixCode.reason, wrongLast.reason);
});

test("checkOrder detects live stock depletion caused by another purchase", () => {
  BoutiqueClock.fixedToday = "2026-11-11";
  const store = new BoutiqueStore();
  // Visitor adds last 2 of registon-boots size 41
  store.addToBag({ itemId: "registon-boots", size: "41", quantity: 2 });
  const snap = store.getState();

  // Simulate another purchase depleting stock directly via internal stock (e.g. concurrent reservation)
  store.reserveStockForTest("registon-boots", "41", 1);

  const check = store.checkOrder(validOrderArgs(store, {
    expectedVersion: snap.bagVersion,
    expectedTotalCents: snap.bagSubtotalCents,
  }));
  assert.equal(check.ok, false);
  assert.equal(check.field, "bag");
});
