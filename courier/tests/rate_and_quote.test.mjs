// Unit tests for CourierData, CourierClock, and CourierStore rate & quote logic.
import assert from "node:assert/strict";
import test from "node:test";
import { CourierData } from "../js/site-data.js";
import { CourierClock, CourierStore } from "../js/site-store.js";

const TODAY = "2026-11-11"; // Wednesday

test("CourierData exposes exact zones, service tiers, time windows, limits, and PII-free seeded shipments", () => {
  assert.deepEqual(
    CourierData.ZONES.map((z) => [z.id, z.name, z.baseCents, z.perKgOver2Cents]),
    [
      ["old-city", "Old City & Registon", 500, 150],
      ["city-center", "New Center & Boulevard", 650, 175],
      ["airport-rail", "Airport & Rail Terminal", 950, 225],
      ["samarkand-suburbs", "Samarkand Suburbs & Urgut Road", 1300, 275],
    ],
  );
  assert.deepEqual(
    CourierData.SERVICE_TIERS.map((t) => [t.id, t.expressFeeCents]),
    [
      ["standard", 0],
      ["express", 450],
    ],
  );
  assert.deepEqual(CourierData.TIME_WINDOWS, ["09:00-12:00", "13:00-17:00", "18:00-21:00"]);
  assert.equal(CourierData.MIN_WEIGHT_KG, 0.1);
  assert.equal(CourierData.MAX_WEIGHT_KG, 30.0);
  assert.equal(CourierData.INCLUDED_KG, 2.0);
  assert.equal(CourierData.WEEKEND_FEE_CENTS, 300);
  assert.equal(CourierData.FRAGILE_FEE_CENTS, 350);
  assert.equal(CourierData.SAME_DAY_CANCEL_FEE_CENTS, 500);
  assert.equal(CourierData.MAX_BOOK_AHEAD_DAYS, 14);
  assert.equal(CourierData.MAX_SLOTS_PER_WINDOW, 4);

  assert.equal(CourierData.SEEDED_SHIPMENTS.length, 3);
  for (const seed of CourierData.SEEDED_SHIPMENTS) {
    assert.equal(seed.senderPhone, undefined);
    assert.equal(seed.pickupAddress, undefined);
    assert.equal(seed.recipientName, undefined);
    assert.equal(seed.recipientAddress, undefined);
    assert.equal(seed.notes, undefined);
  }
});

test("CourierClock pins fixedToday, validates calendar dates, detects weekends, and formats dates", () => {
  CourierClock.fixedToday = TODAY;
  try {
    assert.equal(CourierClock.today(), "2026-11-11");
    assert.equal(CourierClock.format("2026-11-11"), "Wed, Nov 11, 2026");
    assert.equal(CourierClock.addDays("2026-11-11", 2), "2026-11-13");
    assert.equal(CourierClock.addDays("2026-11-11", -1), "2026-11-10");
    assert.equal(CourierClock.daysBetween("2026-11-11", "2026-11-25"), 14);
    assert.equal(CourierClock.daysBetween("2026-11-11", "2026-11-10"), -1);

    // Date validation rejects non-existent calendar dates
    assert.equal(CourierClock.isDate("2026-11-11"), true);
    assert.equal(CourierClock.isDate("2026-02-29"), false);
    assert.equal(CourierClock.isDate("2026-02-30"), false);
    assert.equal(CourierClock.isDate("2026-13-01"), false);
    assert.equal(CourierClock.isDate("not-a-date"), false);

    // Weekend boundary: Fri (false), Sat (true), Sun (true), Mon (false)
    assert.equal(CourierClock.isWeekend("2026-11-13"), false);
    assert.equal(CourierClock.isWeekend("2026-11-14"), true);
    assert.equal(CourierClock.isWeekend("2026-11-15"), true);
    assert.equal(CourierClock.isWeekend("2026-11-16"), false);
  } finally {
    CourierClock.fixedToday = null;
  }
});

test("CourierStore.quoteDelivery enforces exact deterministic weightTenths, zone, tier, weekend, and fragile math", () => {
  CourierClock.fixedToday = TODAY;
  try {
    const store = new CourierStore();

    // Minimum weight 0.1 kg, old-city, standard, weekday, non-fragile => base 500
    const qMin = store.quoteDelivery({
      zone: "old-city",
      serviceTier: "standard",
      date: "2026-11-11",
      weightKg: 0.1,
      fragile: false,
    });
    assert.equal(qMin.ok, true);
    assert.equal(qMin.weightTenths, 1);
    assert.equal(qMin.extraKg, 0);
    assert.equal(qMin.feeCents, 500);
    assert.equal(qMin.feeFormatted, "$5.00");

    // Boundary 2.0 kg => 0 extra kg
    const q20 = store.quoteDelivery({
      zone: "old-city",
      serviceTier: "standard",
      date: "2026-11-12",
      weightKg: 2.0,
      fragile: false,
    });
    assert.equal(q20.ok, true);
    assert.equal(q20.extraKg, 0);
    assert.equal(q20.feeCents, 500);

    // Boundary 2.1 kg => 1 extra kg
    const q21 = store.quoteDelivery({
      zone: "old-city",
      serviceTier: "standard",
      date: "2026-11-12",
      weightKg: 2.1,
      fragile: false,
    });
    assert.equal(q21.ok, true);
    assert.equal(q21.weightTenths, 21);
    assert.equal(q21.extraKg, 1);
    assert.equal(q21.feeCents, 650);

    // 3.0 kg => still 1 extra kg
    const q30 = store.quoteDelivery({
      zone: "old-city",
      serviceTier: "standard",
      date: "2026-11-12",
      weightKg: 3.0,
      fragile: false,
    });
    assert.equal(q30.ok, true);
    assert.equal(q30.extraKg, 1);
    assert.equal(q30.feeCents, 650);

    // 3.2 kg, city-center, express, weekday (Fri), fragile => 650 + 2*175 + 450 + 0 + 350 = 1800
    const q32 = store.quoteDelivery({
      zone: "city-center",
      serviceTier: "express",
      date: "2026-11-13",
      weightKg: 3.2,
      fragile: true,
    });
    assert.equal(q32.ok, true);
    assert.equal(q32.extraKg, 2);
    assert.equal(q32.isWeekend, false);
    assert.equal(q32.feeCents, 1800);
    assert.equal(q32.feeFormatted, "$18.00");

    // Same parcel on Saturday => +300 weekend surcharge = 2100
    const qSat = store.quoteDelivery({
      zone: "city-center",
      serviceTier: "express",
      date: "2026-11-14",
      weightKg: 3.2,
      fragile: true,
    });
    assert.equal(qSat.ok, true);
    assert.equal(qSat.isWeekend, true);
    assert.equal(qSat.feeCents, 2100);
    assert.equal(qSat.feeFormatted, "$21.00");

    // Maximum weight 30.0 kg on Sunday, suburbs, express, fragile => 1300 + 28*275 + 450 + 300 + 350 = 10100
    const qMax = store.quoteDelivery({
      zone: "samarkand-suburbs",
      serviceTier: "express",
      date: "2026-11-15",
      weightKg: 30.0,
      fragile: true,
    });
    assert.equal(qMax.ok, true);
    assert.equal(qMax.extraKg, 28);
    assert.equal(qMax.feeCents, 10100);
    assert.equal(qMax.feeFormatted, "$101.00");

    // Airport & Rail 14 days ahead (Mon 2026-11-25, weekday), 4.0 kg standard non-fragile => 950 + 2*225 = 1400
    const qMaxDay = store.quoteDelivery({
      zone: "airport-rail",
      serviceTier: "standard",
      date: "2026-11-25",
      weightKg: 4.0,
      fragile: false,
    });
    assert.equal(qMaxDay.ok, true);
    assert.equal(qMaxDay.feeCents, 1400);
  } finally {
    CourierClock.fixedToday = null;
  }
});

test("CourierStore.quoteDelivery and problem validate all invalid inputs and bounds", () => {
  CourierClock.fixedToday = TODAY;
  try {
    const store = new CourierStore();
    const valid = {
      zone: "old-city",
      serviceTier: "standard",
      date: "2026-11-12",
      timeWindow: "09:00-12:00",
      weightKg: 2.0,
      fragile: false,
    };
    assert.equal(store.problem(valid), "");

    const badZone = store.quoteDelivery({ ...valid, zone: "bukhara" });
    assert.equal(badZone.ok, false);
    assert.equal(badZone.field, "zone");

    const badTier = store.quoteDelivery({ ...valid, serviceTier: "overnight" });
    assert.equal(badTier.ok, false);
    assert.equal(badTier.field, "serviceTier");

    const pastDate = store.quoteDelivery({ ...valid, date: "2026-11-10" });
    assert.equal(pastDate.ok, false);
    assert.equal(pastDate.field, "date");

    const tooFarDate = store.quoteDelivery({ ...valid, date: "2026-11-26" });
    assert.equal(tooFarDate.ok, false);
    assert.equal(tooFarDate.field, "date");

    const badDate = store.quoteDelivery({ ...valid, date: "2026-02-30" });
    assert.equal(badDate.ok, false);
    assert.equal(badDate.field, "date");

    const badWindow = store.quoteDelivery({ ...valid, timeWindow: "22:00-23:00" });
    assert.equal(badWindow.ok, false);
    assert.equal(badWindow.field, "timeWindow");

    const tooLight = store.quoteDelivery({ ...valid, weightKg: 0.05 });
    assert.equal(tooLight.ok, false);
    assert.equal(tooLight.field, "weightKg");

    const tooHeavy = store.quoteDelivery({ ...valid, weightKg: 30.1 });
    assert.equal(tooHeavy.ok, false);
    assert.equal(tooHeavy.field, "weightKg");

    const nonNumeric = store.quoteDelivery({ ...valid, weightKg: "abc" });
    assert.equal(nonNumeric.ok, false);
    assert.equal(nonNumeric.field, "weightKg");

    assert.ok(store.problem({ ...valid, timeWindow: "" }).length > 0);
  } finally {
    CourierClock.fixedToday = null;
  }
});
