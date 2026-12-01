// Unit tests for CourierStore scheduling, slot capacity, lookup, dynamic cancellation fees, and shared window helpers.
import assert from "node:assert/strict";
import test from "node:test";
import { CourierClock, CourierStore } from "../js/site-store.js";

const TODAY = "2026-11-11"; // Wednesday

const SAMPLE_DETAILS = {
  senderFirstName: "  Malika ",
  senderLastName: " Karimova ",
  senderPhone: " +998 90 123 45 67 ",
  pickupAddress: " 12 Registon St, Samarkand ",
  recipientName: " Dilshod Rakhimov ",
  recipientAddress: " 45 Amir Temur Ave, Samarkand ",
  notes: " Call at gate ",
};

test("CourierStore.scheduleDelivery enforces expectedFeeCents, detailErrors, and MAX_SLOTS_PER_WINDOW", () => {
  CourierClock.fixedToday = TODAY;
  try {
    const store = new CourierStore();
    const request = {
      zone: "city-center",
      serviceTier: "express",
      date: "2026-11-13",
      timeWindow: "09:00-12:00",
      weightKg: 3.2,
      fragile: true,
    };
    const quote = store.quoteDelivery(request);
    assert.equal(quote.ok, true);
    assert.equal(quote.feeCents, 1800);
    // SM-2041 is already scheduled for 2026-11-13 09:00-12:00, so 3 of 4 slots remain
    assert.equal(quote.slotsRemaining, 3);

    // Wrong expectedFeeCents is refused without changing state
    const badFee = store.checkSchedule({ ...request, ...SAMPLE_DETAILS, expectedFeeCents: 1500 });
    assert.equal(badFee.ok, false);
    assert.equal(badFee.field, "expectedFeeCents");
    const badSched = store.scheduleDelivery({ ...request, ...SAMPLE_DETAILS, expectedFeeCents: 1500 });
    assert.equal(badSched.ok, false);
    assert.equal(store.shipments.length, 3);

    // Invalid details return exact field errors in detailErrors and checkSchedule
    const missingDetails = store.detailErrors(request, {
      ...SAMPLE_DETAILS,
      senderFirstName: "  ",
      senderPhone: "abc",
      pickupAddress: "",
      notes: "x".repeat(301),
    });
    assert.ok(missingDetails.senderFirstName);
    assert.ok(missingDetails.senderPhone);
    assert.ok(missingDetails.pickupAddress);
    assert.ok(missingDetails.notes);

    // Fill the remaining 3 slots (bringing total scheduled in 2026-11-13 09:00-12:00 to 4)
    const codes = [];
    for (let i = 0; i < 3; i += 1) {
      const res = store.scheduleDelivery({ ...request, ...SAMPLE_DETAILS, expectedFeeCents: 1800 });
      assert.equal(res.ok, true, res.reason);
      assert.match(res.shipment.code, /^SM-[A-Z0-9]{4}$/);
      assert.equal(res.shipment.status, "scheduled");
      // Receipt omits phone, addresses, and notes
      const text = JSON.stringify(res);
      for (const pii of ["+998", "12 Registon", "Dilshod", "45 Amir Temur", "Call at gate"]) {
        assert.ok(!text.includes(pii), `scheduleDelivery leaked ${pii}`);
      }
      codes.push(res.shipment.code);
    }

    // 5th shipment in same window is refused cleanly
    const overCap = store.scheduleDelivery({ ...request, ...SAMPLE_DETAILS, expectedFeeCents: 1800 });
    assert.equal(overCap.ok, false);
    assert.equal(overCap.field, "timeWindow");
    assert.ok(store.problem({ ...request, expectedFeeCents: 1800 }).length > 0);

    // Quote for that full window also reports refusal
    const fullQuote = store.quoteDelivery(request);
    assert.equal(fullQuote.ok, false);
    assert.equal(fullQuote.field, "timeWindow");

    // Cancelling one frees a slot!
    const cancelRes = store.cancelShipment({
      code: codes[0],
      lastName: "Karimova",
      expectedRefundCents: 1800,
    });
    assert.equal(cancelRes.ok, true, cancelRes.reason);
    const reOpened = store.scheduleDelivery({ ...request, ...SAMPLE_DETAILS, expectedFeeCents: 1800 });
    assert.equal(reOpened.ok, true, reOpened.reason);
  } finally {
    CourierClock.fixedToday = null;
  }
});

test("CourierStore.lookUpShipment and cancelShipment enforce exact match, omit PII, and shift fees dynamically at midnight", () => {
  CourierClock.fixedToday = TODAY;
  try {
    const store = new CourierStore();

    // Lookup SM-2041 (dateOffset 2 -> 2026-11-13, fee 1800) with messy case/whitespace
    const found = store.lookUpShipment({ code: " sm-2041 ", lastName: "  TURSUNOV " });
    assert.equal(found.ok, true);
    assert.equal(found.shipment.code, "SM-2041");
    assert.equal(found.shipment.feeCents, 1800);
    assert.equal(found.cancellable, true);
    assert.equal(found.cancellation.cancelFeeCents, 0);
    assert.equal(found.cancellation.refundCents, 1800);

    // Near misses must fail
    for (const [code, lastName] of [
      ["SM-2041", "Tursun"],
      ["SM-2041", "Tursunova"],
      ["SM-2041", "Rustam"],
      ["SM-204", "Tursunov"],
      ["SM-20411", "Tursunov"],
      ["SM-2041", "Nazarova"],
    ]) {
      const miss = store.lookUpShipment({ code, lastName });
      assert.equal(miss.ok, false, `${code}/${lastName}`);
      assert.equal(JSON.stringify(miss).includes("Tursunov"), false);
      assert.equal(JSON.stringify(miss).includes("Nazarova"), false);
    }

    // Same-day seeded shipment SM-6198 (old-city, standard, 1.5kg, dateOffset 0 -> fee 500, same-day fee 500 capped at 500 -> refund 0)
    const sameDay = store.lookUpShipment({ code: "SM-6198", lastName: "Nazarova" });
    assert.equal(sameDay.ok, true);
    assert.equal(sameDay.shipment.feeCents, 500);
    assert.equal(sameDay.cancellation.cancelFeeCents, 500);
    assert.equal(sameDay.cancellation.refundCents, 0);

    // Midnight shift test on SM-2041: initially looked up on 2026-11-11 with refund 1800,
    // then clock advances to 2026-11-13 (pickup day): expectedRefundCents 1800 must be refused!
    CourierClock.fixedToday = "2026-11-13";
    const shiftedLookup = store.lookUpShipment({ code: "SM-2041", lastName: "Tursunov" });
    assert.equal(shiftedLookup.cancellation.cancelFeeCents, 500);
    assert.equal(shiftedLookup.cancellation.refundCents, 1300);

    const staleCancel = store.cancelShipment({
      code: "SM-2041",
      lastName: "Tursunov",
      expectedRefundCents: 1800,
    });
    assert.equal(staleCancel.ok, false);
    assert.equal(staleCancel.field, "expectedRefundCents");

    // Using updated refundCents 1300 succeeds
    const validCancel = store.cancelShipment({
      code: "SM-2041",
      lastName: "Tursunov",
      expectedRefundCents: 1300,
    });
    assert.equal(validCancel.ok, true);
    assert.equal(validCancel.refundCents, 1300);
    assert.equal(validCancel.cancelFeeCents, 500);

    // Already cancelled SM-9004 cannot be cancelled again
    const alreadyCancelled = store.cancelShipment({
      code: "SM-9004",
      lastName: "Alimov",
      expectedRefundCents: 0,
    });
    assert.equal(alreadyCancelled.ok, false);

    // Past date shipment cannot be cancelled online
    CourierClock.fixedToday = "2026-11-14";
    const pastCancel = store.cancelShipment({
      code: "SM-6198",
      lastName: "Nazarova",
      expectedRefundCents: 0,
    });
    assert.equal(pastCancel.ok, false);
  } finally {
    CourierClock.fixedToday = null;
  }
});

test("CourierStore summaryLines and submit work identically for form and ScheduleWindow", () => {
  CourierClock.fixedToday = TODAY;
  try {
    const store = new CourierStore();
    const request = {
      zone: "airport-rail",
      serviceTier: "standard",
      date: "2026-11-14", // Saturday -> +300 weekend
      timeWindow: "13:00-17:00",
      weightKg: 2.5, // extraKg = 1 -> +225
      fragile: true, // +350
      expectedFeeCents: 1825, // 950 + 225 + 0 + 300 + 350 = 1825
      parcelSummary: "Ceramic bowl set",
    };
    const lines = store.summaryLines(request);
    assert.ok(Array.isArray(lines) && lines.length >= 4);
    assert.ok(lines.some((line) => line.includes("Airport & Rail Terminal")));
    assert.ok(lines.some((line) => line.includes("$18.25")));
    assert.ok(lines.some((line) => line.includes("Ceramic bowl set")));

    const done = store.submit(request, SAMPLE_DETAILS);
    assert.equal(done.ok, true);
    assert.match(done.code, /^SM-[A-Z0-9]{4}$/);
    assert.equal(done.feeFormatted, "$18.25");

    // Verify stored record has trimmed details and lookup omits PII
    const lookedUp = store.lookUpShipment({ code: done.code, lastName: "Karimova" });
    assert.equal(lookedUp.ok, true);
    assert.equal(lookedUp.shipment.senderName, "Malika Karimova");
    const serialized = JSON.stringify(lookedUp);
    for (const pii of ["+998", "12 Registon", "Dilshod", "45 Amir Temur", "Call at gate"]) {
      assert.ok(!serialized.includes(pii), `lookUpShipment leaked ${pii}`);
    }
  } finally {
    CourierClock.fixedToday = null;
  }
});
