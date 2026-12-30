"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var Core = require("../src/core.js");

var REF_NOW = "2026-12-14T09:00:00.000Z";

function freshState() {
  return Core.buildSeedState(REF_NOW);
}

/* === US-01: INBOUND LOT REGISTRATION & VALIDATION === */

test("US-01: valid batch registration creates 'in' StockMovement and updates capacity", function () {
  var state = freshState();
  var freeBefore = Core.freeCapacity(state, "FAC-01");
  var res = Core.registerBatch(state, {
    productId: "PRD-01",
    facilityId: "FAC-01",
    batchNumber: "B-TOM-9001",
    quantity: 250,
    productionDate: "2026-12-14",
    expirationDate: "2026-12-24",
    optimalTemperature: 8
  }, REF_NOW);

  assert.equal(res.ok, true);
  assert.equal(res.errors.length, 0);
  assert.equal(res.batch.batchNumber, "B-TOM-9001");
  assert.equal(res.movement.movementType, "in");
  assert.equal(res.movement.quantity, 250);
  assert.equal(res.movement.timestamp, REF_NOW);
  assert.equal(Core.freeCapacity(state, "FAC-01"), freeBefore - 250);
});

test("US-01: duplicate batchNumber is rejected case-insensitively", function () {
  var state = freshState();
  var res = Core.registerBatch(state, {
    productId: "PRD-01",
    facilityId: "FAC-01",
    batchNumber: "b-tom-1017",
    quantity: 50,
    productionDate: "2026-12-14",
    expirationDate: "2026-12-20",
    optimalTemperature: 8
  }, REF_NOW);

  assert.equal(res.ok, false);
  assert.ok(res.errors.some(function (e) { return e.id === "reg-batch"; }));
});

test("US-01: quantity <= 0 and capacity overflow are rejected", function () {
  var state = freshState();
  var zeroRes = Core.registerBatch(state, {
    productId: "PRD-01",
    facilityId: "FAC-01",
    batchNumber: "B-TOM-9002",
    quantity: 0,
    productionDate: "2026-12-14",
    expirationDate: "2026-12-20",
    optimalTemperature: 8
  }, REF_NOW);
  assert.equal(zeroRes.ok, false);
  assert.ok(zeroRes.errors.some(function (e) { return e.id === "reg-qty"; }));

  var overflowRes = Core.registerBatch(state, {
    productId: "PRD-01",
    facilityId: "FAC-01",
    batchNumber: "B-TOM-9003",
    quantity: 9000,
    productionDate: "2026-12-14",
    expirationDate: "2026-12-20",
    optimalTemperature: 8
  }, REF_NOW);
  assert.equal(overflowRes.ok, false);
  assert.ok(overflowRes.errors.some(function (e) { return e.id === "reg-qty"; }));
});

test("US-01: incompatible unitType vs facility capacityUnit is rejected", function () {
  var state = freshState();
  var res = Core.registerBatch(state, {
    productId: "PRD-01",
    facilityId: "FAC-02",
    batchNumber: "B-TOM-9004",
    quantity: 10,
    productionDate: "2026-12-14",
    expirationDate: "2026-12-20",
    optimalTemperature: 8
  }, REF_NOW);

  assert.equal(res.ok, false);
  assert.ok(res.errors.some(function (e) {
    return e.id === "reg-facility" && e.message.indexOf("Incompatible unitType") !== -1;
  }));
});

test("US-01: expirationDate <= productionDate and invalid calendar dates are rejected", function () {
  var state = freshState();
  var sameDay = Core.registerBatch(state, {
    productId: "PRD-01",
    facilityId: "FAC-01",
    batchNumber: "B-TOM-9005",
    quantity: 10,
    productionDate: "2026-12-14",
    expirationDate: "2026-12-14",
    optimalTemperature: 8
  }, REF_NOW);
  assert.equal(sameDay.ok, false);
  assert.ok(sameDay.errors.some(function (e) { return e.id === "reg-exp-date"; }));

  var badCalendar = Core.registerBatch(state, {
    productId: "PRD-01",
    facilityId: "FAC-01",
    batchNumber: "B-TOM-9006",
    quantity: 10,
    productionDate: "2026-02-30",
    expirationDate: "2026-03-10",
    optimalTemperature: 8
  }, REF_NOW);
  assert.equal(badCalendar.ok, false);
  assert.ok(badCalendar.errors.some(function (e) { return e.id === "reg-prod-date"; }));
});

/* === US-02: FEFO ENGINE, DISPATCH, CRITICAL ALERTS & SPLIT DISPATCH === */

test("US-02: FEFO sorts ascending by expirationDate with batchNumber tie-break and excludes expired lots", function () {
  var state = freshState();
  Core.registerBatch(state, {
    productId: "PRD-01",
    facilityId: "FAC-01",
    batchNumber: "B-TOM-1000",
    quantity: 100,
    productionDate: "2026-12-10",
    expirationDate: "2026-12-17",
    optimalTemperature: 8
  }, REF_NOW);

  var tomFefo = Core.getFefoBatchesForProduct(state, "PRD-01", REF_NOW);
  assert.equal(tomFefo[0].batchNumber, "B-TOM-1000");
  assert.equal(tomFefo[1].batchNumber, "B-TOM-1017");
  assert.equal(tomFefo[2].batchNumber, "B-TOM-0228");

  var yogFefo = Core.getFefoBatchesForProduct(state, "PRD-03", REF_NOW);
  assert.equal(yogFefo.some(function (b) { return b.batchNumber === "B-YOG-0991"; }), false);
  assert.equal(yogFefo[0].batchNumber, "B-YOG-1119");
});

test("US-02: dispatch reduces quantity, logs 'out' StockMovement, rejects over-dispatch, and triggers critical alert", function () {
  var state = freshState();
  var overRes = Core.dispatchFromBatch(state, {
    productId: "PRD-01",
    batchNumber: "B-TOM-1017",
    quantity: 500
  }, REF_NOW);
  assert.equal(overRes.ok, false);

  var okRes = Core.dispatchFromBatch(state, {
    productId: "PRD-01",
    batchNumber: "B-TOM-1017",
    quantity: 200
  }, REF_NOW);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.batch.quantity, 220);
  assert.equal(okRes.movement.movementType, "out");
  assert.equal(okRes.movement.quantity, 200);
  assert.equal(okRes.totalRemaining, 1080);
  assert.equal(okRes.isCritical, true);
});

test("US-02: planSplitDispatch allocates across multiple batches in FEFO order", function () {
  var state = freshState();
  var plan = Core.planSplitDispatch(state, "PRD-01", 600, REF_NOW);
  assert.equal(plan.ok, true);
  assert.equal(plan.shortfall, 0);
  assert.equal(plan.allocations.length, 2);
  assert.equal(plan.allocations[0].batchNumber, "B-TOM-1017");
  assert.equal(plan.allocations[0].quantity, 420);
  assert.equal(plan.allocations[1].batchNumber, "B-TOM-0228");
  assert.equal(plan.allocations[1].quantity, 180);
});

/* === US-03: FRESHNESS AGENT & SENSOR STATION TELEMETRY === */

test("US-03: FreshnessAgent analyzes SensorStation temp & consumption velocity without duplicating pending actions", function () {
  var state = freshState();
  var disposal = state.AgentAction.find(function (a) {
    return a.batchNumber === "B-YOG-0991" && a.actionType === "spoiled food disposal";
  });
  assert.ok(disposal);
  assert.equal(disposal.riskScore, 100);
  assert.equal(disposal.urgencyLevel, "high");

  var tomDiscount = state.AgentAction.find(function (a) {
    return a.batchNumber === "B-TOM-1017" && a.actionType === "discount promotion";
  });
  assert.ok(tomDiscount);
  assert.equal(tomDiscount.urgencyLevel, "high");
  assert.ok(tomDiscount.reasoning.indexOf("11.5") !== -1);

  var countBefore = state.AgentAction.length;
  var secondRun = state.FreshnessAgent.analyzeBatches(state, REF_NOW);
  assert.equal(secondRun.length, 0);
  assert.equal(state.AgentAction.length, countBefore);
});

test("US-03: nearly-expiring batch with <= 2 days triggers processing route", function () {
  var state = freshState();
  Core.registerBatch(state, {
    productId: "PRD-01",
    facilityId: "FAC-01",
    batchNumber: "B-TOM-SOON",
    quantity: 300,
    productionDate: "2026-12-10",
    expirationDate: "2026-12-16",
    optimalTemperature: 8
  }, REF_NOW);

  var added = Core.analyzeBatches(state, REF_NOW);
  var proc = added.find(function (a) { return a.batchNumber === "B-TOM-SOON"; });
  assert.ok(proc);
  assert.equal(proc.actionType, "processing route");
  assert.equal(proc.urgencyLevel, "high");
});

/* === US-04: COMMAND CENTER APPROVE, REJECT, & UNDO === */

test("US-04: approve disposal zeroes batch, logs 'wasted' in auditMovements, and undo restores exact state", function () {
  var state = freshState();
  var disposal = state.AgentAction.find(function (a) {
    return a.batchNumber === "B-YOG-0991" && a.actionType === "spoiled food disposal";
  });
  var freeBefore = Core.freeCapacity(state, "FAC-01");
  var movCountBefore = state.StockMovement.length;

  var appRes = Core.approveAgentAction(state, disposal.actionId, REF_NOW);
  assert.equal(appRes.ok, true);
  assert.equal(disposal.approvalStatus, "approved");
  assert.equal(Core.byId(state.Batch, "batchNumber", "B-YOG-0991").quantity, 0);
  assert.equal(appRes.movement.movementType, "wasted");
  assert.equal(Core.freeCapacity(state, "FAC-01"), freeBefore + 45);
  assert.ok(Core.auditMovements(state).some(function (m) {
    return m.movementId === appRes.movement.movementId && m.movementType === "wasted";
  }));

  var undoRes = Core.undoAgentAction(state, disposal.actionId);
  assert.equal(undoRes.ok, true);
  assert.equal(disposal.approvalStatus, "reverted");
  assert.equal(Core.byId(state.Batch, "batchNumber", "B-YOG-0991").quantity, 45);
  assert.equal(Core.freeCapacity(state, "FAC-01"), freeBefore);
  assert.equal(state.StockMovement.length, movCountBefore);
});

test("US-04: approve discount sets discountPercent, reject leaves stock untouched, and undo reverts cleanly", function () {
  var state = freshState();
  var tomAction = state.AgentAction.find(function (a) {
    return a.batchNumber === "B-TOM-1017" && a.actionType === "discount promotion";
  });
  var yogAction = state.AgentAction.find(function (a) {
    return a.batchNumber === "B-YOG-1119" && a.actionType === "discount promotion";
  });

  var appDiscount = Core.approveAgentAction(state, tomAction.actionId, REF_NOW);
  assert.equal(appDiscount.ok, true);
  var tomBatch = Core.byId(state.Batch, "batchNumber", "B-TOM-1017");
  assert.equal(tomBatch.discountPercent, 25);

  Core.undoAgentAction(state, tomAction.actionId);
  assert.equal(tomAction.approvalStatus, "reverted");
  assert.equal(tomBatch.discountPercent, undefined);

  var rejRes = Core.rejectAgentAction(state, yogAction.actionId);
  assert.equal(rejRes.ok, true);
  assert.equal(yogAction.approvalStatus, "rejected");
  assert.equal(Core.byId(state.Batch, "batchNumber", "B-YOG-1119").quantity, 620);

  Core.undoAgentAction(state, yogAction.actionId);
  assert.equal(yogAction.approvalStatus, "reverted");
});
