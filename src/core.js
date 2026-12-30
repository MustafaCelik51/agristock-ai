(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.AgriStockCore = factory();
  }
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var STORAGE_KEY = "agristock.sprint2.v1";
  var LEGACY_STORAGE_KEY = "agristock.sprint1.v1";

  /* === 1. STRICT DOMAIN MODEL (ASSIGNMENTS #1-#3 ALIGNMENT) === */

  class StorageFacility {
    constructor(data) {
      this.facilityId = data.facilityId;
      this.name = data.name;
      this.address = data.address;
      this.totalCapacity = data.totalCapacity;
      this.facilityType = data.facilityType;
      this.capacityUnit = data.capacityUnit || inferFacilityUnit(data);
    }
  }

  class FoodProduct {
    constructor(data) {
      this.productId = data.productId;
      this.name = data.name;
      this.category = data.category;
      this.unitType = data.unitType;
      this.criticalStockThreshold = data.criticalStockThreshold;
      this.dailyConsumptionRate = typeof data.dailyConsumptionRate === "number" && Number.isFinite(data.dailyConsumptionRate)
        ? data.dailyConsumptionRate
        : defaultConsumptionRate(data.productId);
    }
  }

  class Batch {
    constructor(data) {
      this.batchNumber = data.batchNumber;
      this.productId = data.productId;
      this.facilityId = data.facilityId;
      this.productionDate = data.productionDate;
      this.expirationDate = data.expirationDate;
      this.quantity = data.quantity;
      this.optimalTemperature = data.optimalTemperature;
      if (typeof data.discountPercent === "number" && Number.isFinite(data.discountPercent)) {
        this.discountPercent = data.discountPercent;
      }
      if (typeof data.routingStatus === "string" && data.routingStatus) {
        this.routingStatus = data.routingStatus;
      }
      if (data.priorityDispatch) {
        this.priorityDispatch = true;
      }
    }
  }

  class StockMovement {
    constructor(data) {
      this.movementId = data.movementId;
      this.timestamp = data.timestamp;
      this.movementType = data.movementType;
      this.batchNumber = data.batchNumber;
      this.facilityId = data.facilityId;
      this.quantity = data.quantity;
    }
  }

  class SensorStation {
    constructor(data) {
      this.stationId = data.stationId;
      this.facilityId = data.facilityId;
      this.currentTemperature = data.currentTemperature;
      this.currentHumidity = data.currentHumidity;
      this.lastMeasurementTime = data.lastMeasurementTime;
    }
  }

  class AgentAction {
    constructor(data) {
      this.actionId = data.actionId;
      this.agentId = data.agentId;
      this.batchNumber = data.batchNumber;
      this.actionType = data.actionType;
      this.urgencyLevel = data.urgencyLevel;
      this.approvalStatus = data.approvalStatus || "pending";
      this.riskScore = data.riskScore;
      this.recommendation = data.recommendation;
      this.reasoning = data.reasoning;
      this.createdAt = data.createdAt;
      this.snapshot = data.snapshot || null;
    }
  }

  class FreshnessAgent {
    constructor(data) {
      var src = data || {};
      this.agentId = src.agentId || "AGT-FRESH-01";
      this.modelVersion = src.modelVersion || "freshness-rules-v2.0";
      this.operationalStatus = src.operationalStatus || "active";
      this.lastAnalysisTimestamp = src.lastAnalysisTimestamp || null;
    }

    analyzeBatches(state, referenceNow) {
      var now = toRefDate(referenceNow);
      this.operationalStatus = "scanning";
      var created = [];
      var batches = activeBatches(state);
      var stations = Array.isArray(state.SensorStation) ? state.SensorStation : [];
      if (!Array.isArray(state.AgentAction)) state.AgentAction = [];

      for (var i = 0; i < batches.length; i += 1) {
        var batch = batches[i];
        var product = productById(state, batch.productId);
        var facility = facilityById(state, batch.facilityId);
        var daysLeft = shelfLifeDays(batch.expirationDate, now);
        var consumptionRate = product && product.dailyConsumptionRate > 0 ? product.dailyConsumptionRate : 0;
        var daysToSellOut = consumptionRate > 0 ? roundQty(batch.quantity / consumptionRate) : 0;

        var facilityStations = stations.filter(function (s) {
          return s.facilityId === batch.facilityId;
        });
        var maxStationTemp = facilityStations.length
          ? Math.max.apply(null, facilityStations.map(function (s) { return s.currentTemperature; }))
          : batch.optimalTemperature;
        var maxHumidity = facilityStations.length
          ? Math.max.apply(null, facilityStations.map(function (s) { return s.currentHumidity; }))
          : 0;
        var tempDeviation = roundQty(Math.max(0, maxStationTemp - batch.optimalTemperature));
        var highHumidity = maxHumidity > 85;

        var candidate = evaluateBatchRisk({
          batch: batch,
          product: product,
          facility: facility,
          daysLeft: daysLeft,
          daysToSellOut: daysToSellOut,
          consumptionRate: consumptionRate,
          maxStationTemp: maxStationTemp,
          maxHumidity: maxHumidity,
          tempDeviation: tempDeviation,
          highHumidity: highHumidity
        });

        if (!candidate) continue;

        var duplicatePending = state.AgentAction.some(function (existing) {
          return existing.approvalStatus === "pending" &&
            existing.batchNumber === batch.batchNumber &&
            existing.actionType === candidate.actionType;
        });
        if (duplicatePending) continue;

        var action = new AgentAction({
          actionId: nextActionId(state),
          agentId: this.agentId,
          batchNumber: batch.batchNumber,
          actionType: candidate.actionType,
          urgencyLevel: candidate.urgencyLevel,
          approvalStatus: "pending",
          riskScore: candidate.riskScore,
          recommendation: candidate.recommendation,
          reasoning: candidate.reasoning,
          createdAt: now.toISOString(),
          snapshot: null
        });
        state.AgentAction.unshift(action);
        created.push(action);
      }

      this.lastAnalysisTimestamp = now.toISOString();
      this.operationalStatus = "active";
      return created;
    }
  }

  /* === 2. DETERMINISTIC DATE & UNIT HELPERS === */

  function inferFacilityUnit(facility) {
    if (!facility) return "kg";
    if (facility.facilityId === "FAC-01") return "kg";
    if (facility.facilityId === "FAC-02") return "ton";
    if (typeof facility.facilityType === "string" && facility.facilityType.toLowerCase().indexOf("dry") !== -1) {
      return "ton";
    }
    return "kg";
  }

  function defaultConsumptionRate(productId) {
    if (productId === "PRD-01") return 120;
    if (productId === "PRD-02") return 0.5;
    if (productId === "PRD-03") return 80;
    return 50;
  }

  function getFacilityUnit(facility) {
    if (!facility) return null;
    return facility.capacityUnit || inferFacilityUnit(facility);
  }

  function toRefDate(referenceNow) {
    if (referenceNow instanceof Date) {
      return Number.isNaN(referenceNow.getTime()) ? new Date() : new Date(referenceNow.getTime());
    }
    if (typeof referenceNow === "string" && referenceNow.trim()) {
      var parsed = new Date(referenceNow);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return new Date();
  }

  function isoDateOffset(offsetDays, referenceNow) {
    var now = toRefDate(referenceNow);
    var utc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays));
    return utc.toISOString().slice(0, 10);
  }

  function isoTimestampOffset(offsetDays, hourUtc, minuteUtc, referenceNow) {
    var now = toRefDate(referenceNow);
    var utc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays, hourUtc, minuteUtc, 0));
    return utc.toISOString();
  }

  function isValidIsoDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var parts = value.split("-").map(Number);
    var dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return dt.getUTCFullYear() === parts[0] &&
      dt.getUTCMonth() === parts[1] - 1 &&
      dt.getUTCDate() === parts[2];
  }

  function shelfLifeDays(expirationDate, referenceNow) {
    var now = toRefDate(referenceNow);
    var start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    var parts = expirationDate.split("-").map(Number);
    var exp = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    return Math.round((exp - start) / 86400000);
  }

  function roundQty(value) {
    return Math.round(value * 1000) / 1000;
  }

  function formatNumber(value) {
    return Number(value).toLocaleString("en-GB", { maximumFractionDigits: 3 });
  }

  function withUnit(amount, unit) {
    return formatNumber(amount) + "\u00a0" + unit;
  }

  /* === 3. SEEDING & MIGRATION === */

  function buildDefaultSensors(referenceNow) {
    var ts = isoTimestampOffset(0, 8, 30, referenceNow);
    return [
      new SensorStation({
        stationId: "SNS-01",
        facilityId: "FAC-01",
        currentTemperature: 11.5,
        currentHumidity: 82,
        lastMeasurementTime: ts
      }),
      new SensorStation({
        stationId: "SNS-02",
        facilityId: "FAC-01",
        currentTemperature: 5.2,
        currentHumidity: 78,
        lastMeasurementTime: ts
      }),
      new SensorStation({
        stationId: "SNS-03",
        facilityId: "FAC-02",
        currentTemperature: 16.0,
        currentHumidity: 52,
        lastMeasurementTime: ts
      })
    ];
  }

  function buildDefaultAgent() {
    return new FreshnessAgent({
      agentId: "AGT-FRESH-01",
      modelVersion: "freshness-rules-v2.0",
      operationalStatus: "active",
      lastAnalysisTimestamp: null
    });
  }

  function buildSeedState(referenceNow) {
    var ref = toRefDate(referenceNow);

    var facilities = [
      new StorageFacility({
        facilityId: "FAC-01",
        name: "Antalya Cold Store",
        address: "1. Cadde, Döşemealtı OSB, Antalya",
        totalCapacity: 8000,
        facilityType: "Cold Storage",
        capacityUnit: "kg"
      }),
      new StorageFacility({
        facilityId: "FAC-02",
        name: "Konya Grain Shed",
        address: "Ankara Yolu, Selçuklu, Konya",
        totalCapacity: 120,
        facilityType: "Dry Warehouse",
        capacityUnit: "ton"
      })
    ];

    var products = [
      new FoodProduct({
        productId: "PRD-01",
        name: "Roma tomato",
        category: "Fresh Vegetables",
        unitType: "kg",
        criticalStockThreshold: 1100,
        dailyConsumptionRate: 120
      }),
      new FoodProduct({
        productId: "PRD-02",
        name: "Durum wheat",
        category: "Grains",
        unitType: "ton",
        criticalStockThreshold: 8,
        dailyConsumptionRate: 0.5
      }),
      new FoodProduct({
        productId: "PRD-03",
        name: "Strained yoghurt",
        category: "Dairy",
        unitType: "kg",
        criticalStockThreshold: 500,
        dailyConsumptionRate: 80
      })
    ];

    var batches = [
      new Batch({
        batchNumber: "B-YOG-0991",
        productId: "PRD-03",
        facilityId: "FAC-01",
        productionDate: isoDateOffset(-9, ref),
        expirationDate: isoDateOffset(-1, ref),
        quantity: 45,
        optimalTemperature: 4
      }),
      new Batch({
        batchNumber: "B-TOM-1017",
        productId: "PRD-01",
        facilityId: "FAC-01",
        productionDate: isoDateOffset(-4, ref),
        expirationDate: isoDateOffset(3, ref),
        quantity: 420,
        optimalTemperature: 8
      }),
      new Batch({
        batchNumber: "B-YOG-1119",
        productId: "PRD-03",
        facilityId: "FAC-01",
        productionDate: isoDateOffset(-3, ref),
        expirationDate: isoDateOffset(5, ref),
        quantity: 620,
        optimalTemperature: 4
      }),
      new Batch({
        batchNumber: "B-TOM-0228",
        productId: "PRD-01",
        facilityId: "FAC-01",
        productionDate: isoDateOffset(-12, ref),
        expirationDate: isoDateOffset(14, ref),
        quantity: 860,
        optimalTemperature: 8
      }),
      new Batch({
        batchNumber: "B-WHT-1102",
        productId: "PRD-02",
        facilityId: "FAC-02",
        productionDate: isoDateOffset(-42, ref),
        expirationDate: isoDateOffset(230, ref),
        quantity: 18,
        optimalTemperature: 15
      })
    ];

    var movements = [
      new StockMovement({
        movementId: "MOV-2405",
        timestamp: isoTimestampOffset(-9, 6, 15, ref),
        movementType: "in",
        batchNumber: "B-YOG-0991",
        facilityId: "FAC-01",
        quantity: 45
      }),
      new StockMovement({
        movementId: "MOV-2404",
        timestamp: isoTimestampOffset(-3, 6, 20, ref),
        movementType: "in",
        batchNumber: "B-YOG-1119",
        facilityId: "FAC-01",
        quantity: 620
      }),
      new StockMovement({
        movementId: "MOV-2403",
        timestamp: isoTimestampOffset(-4, 5, 45, ref),
        movementType: "in",
        batchNumber: "B-TOM-1017",
        facilityId: "FAC-01",
        quantity: 420
      }),
      new StockMovement({
        movementId: "MOV-2402",
        timestamp: isoTimestampOffset(-12, 7, 10, ref),
        movementType: "in",
        batchNumber: "B-TOM-0228",
        facilityId: "FAC-01",
        quantity: 860
      }),
      new StockMovement({
        movementId: "MOV-2401",
        timestamp: isoTimestampOffset(-42, 9, 0, ref),
        movementType: "in",
        batchNumber: "B-WHT-1102",
        facilityId: "FAC-02",
        quantity: 18
      })
    ];

    var state = {
      StorageFacility: facilities,
      FoodProduct: products,
      Batch: batches,
      StockMovement: movements,
      SensorStation: buildDefaultSensors(ref),
      FreshnessAgent: buildDefaultAgent(),
      AgentAction: []
    };

    state.FreshnessAgent.analyzeBatches(state, ref);
    return state;
  }

  function normalizeLedgerShape(raw, referenceNow) {
    if (!raw || typeof raw !== "object") return null;
    var facilities = Array.isArray(raw.StorageFacility) ? raw.StorageFacility : raw.facilities;
    var products = Array.isArray(raw.FoodProduct) ? raw.FoodProduct : raw.products;
    var batches = Array.isArray(raw.Batch) ? raw.Batch : raw.batches;
    var movements = Array.isArray(raw.StockMovement) ? raw.StockMovement : raw.movements;
    if (!Array.isArray(facilities) || !facilities.length) return null;
    if (!Array.isArray(products) || !products.length) return null;
    if (!Array.isArray(batches) || !Array.isArray(movements)) return null;

    var facilitiesOk = facilities.every(function (facility) {
      return typeof facility.facilityId === "string" && facility.facilityId &&
        typeof facility.name === "string" &&
        typeof facility.address === "string" &&
        typeof facility.totalCapacity === "number" && Number.isFinite(facility.totalCapacity) &&
        typeof facility.facilityType === "string";
    });
    var productsOk = products.every(function (product) {
      return typeof product.productId === "string" && product.productId &&
        typeof product.name === "string" &&
        typeof product.category === "string" &&
        typeof product.unitType === "string" &&
        typeof product.criticalStockThreshold === "number" && Number.isFinite(product.criticalStockThreshold);
    });
    var batchesOk = batches.every(function (batch) {
      return typeof batch.batchNumber === "string" && batch.batchNumber &&
        typeof batch.productId === "string" &&
        typeof batch.facilityId === "string" &&
        isValidIsoDate(batch.productionDate) &&
        isValidIsoDate(batch.expirationDate) &&
        typeof batch.quantity === "number" && Number.isFinite(batch.quantity) && batch.quantity >= 0 &&
        typeof batch.optimalTemperature === "number" && Number.isFinite(batch.optimalTemperature);
    });
    var movementsOk = movements.every(function (movement) {
      return typeof movement.movementId === "string" && movement.movementId &&
        typeof movement.timestamp === "string" &&
        (movement.movementType === "in" || movement.movementType === "out" || movement.movementType === "wasted") &&
        typeof movement.batchNumber === "string" &&
        typeof movement.facilityId === "string" &&
        typeof movement.quantity === "number" && Number.isFinite(movement.quantity) && movement.quantity > 0;
    });

    if (!facilitiesOk || !productsOk || !batchesOk || !movementsOk) return null;

    var sensors = Array.isArray(raw.SensorStation) && raw.SensorStation.length
      ? raw.SensorStation.map(function (s) { return new SensorStation(s); })
      : buildDefaultSensors(referenceNow);

    var agent = raw.FreshnessAgent && typeof raw.FreshnessAgent === "object"
      ? new FreshnessAgent(raw.FreshnessAgent)
      : buildDefaultAgent();

    var actions = Array.isArray(raw.AgentAction)
      ? raw.AgentAction.map(function (a) { return new AgentAction(a); })
      : [];

    var state = {
      StorageFacility: facilities.map(function (item) { return new StorageFacility(item); }),
      FoodProduct: products.map(function (item) { return new FoodProduct(item); }),
      Batch: batches.map(function (item) { return new Batch(item); }),
      StockMovement: movements.map(function (item) { return new StockMovement(item); }),
      SensorStation: sensors,
      FreshnessAgent: agent,
      AgentAction: actions
    };

    if (!Array.isArray(raw.AgentAction)) {
      state.FreshnessAgent.analyzeBatches(state, referenceNow);
    }

    return state;
  }

  function migrateSprint1ToSprint2(rawSprint1, referenceNow) {
    var migrated = normalizeLedgerShape(rawSprint1, referenceNow);
    if (!migrated) return null;
    if (!migrated.SensorStation || !migrated.SensorStation.length) {
      migrated.SensorStation = buildDefaultSensors(referenceNow);
    }
    if (!migrated.FreshnessAgent) {
      migrated.FreshnessAgent = buildDefaultAgent();
    }
    if (!Array.isArray(migrated.AgentAction)) {
      migrated.AgentAction = [];
    }
    if (migrated.AgentAction.length === 0) {
      migrated.FreshnessAgent.analyzeBatches(migrated, referenceNow);
    }
    return migrated;
  }

  /* === 4. QUERY & CAPACITY HELPERS === */

  function byId(list, key, id) {
    if (!Array.isArray(list)) return null;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i][key] === id) return list[i];
    }
    return null;
  }

  function productById(state, productId) {
    return state ? byId(state.FoodProduct, "productId", productId) : null;
  }

  function facilityById(state, facilityId) {
    return state ? byId(state.StorageFacility, "facilityId", facilityId) : null;
  }

  function occupiedCapacity(state, facilityId) {
    return roundQty(state.Batch.reduce(function (sum, batch) {
      return batch.facilityId === facilityId ? sum + batch.quantity : sum;
    }, 0));
  }

  function freeCapacity(state, facilityId) {
    var facility = facilityById(state, facilityId);
    if (!facility) return 0;
    return roundQty(Math.max(0, facility.totalCapacity - occupiedCapacity(state, facilityId)));
  }

  function activeBatches(state) {
    return state.Batch
      .filter(function (batch) { return batch.quantity > 0; })
      .slice()
      .sort(function (a, b) {
        if (a.expirationDate < b.expirationDate) return -1;
        if (a.expirationDate > b.expirationDate) return 1;
        if (a.batchNumber < b.batchNumber) return -1;
        if (a.batchNumber > b.batchNumber) return 1;
        return 0;
      });
  }

  function getFefoBatchesForProduct(state, productId, referenceNow) {
    var ref = toRefDate(referenceNow);
    return activeBatches(state).filter(function (batch) {
      return batch.productId === productId && shelfLifeDays(batch.expirationDate, ref) >= 0;
    });
  }

  function fefoBatchNumber(state, productId, referenceNow) {
    var match = getFefoBatchesForProduct(state, productId, referenceNow)[0];
    return match ? match.batchNumber : null;
  }

  function fefoPrioritySet(state, referenceNow) {
    var ref = toRefDate(referenceNow);
    var seen = {};
    var ids = {};
    activeBatches(state).forEach(function (batch) {
      if (shelfLifeDays(batch.expirationDate, ref) < 0) return;
      if (seen[batch.productId]) return;
      seen[batch.productId] = true;
      ids[batch.batchNumber] = true;
    });
    return ids;
  }

  function productTotal(state, productId) {
    return roundQty(state.Batch.reduce(function (sum, batch) {
      return batch.productId === productId ? sum + batch.quantity : sum;
    }, 0));
  }

  function criticalProducts(state) {
    if (!state) return [];
    return state.FoodProduct.filter(function (product) {
      return productTotal(state, product.productId) < product.criticalStockThreshold;
    });
  }

  function auditMovements(state) {
    return state.StockMovement
      .filter(function (movement) {
        return movement.movementType === "in" ||
          movement.movementType === "out" ||
          movement.movementType === "wasted";
      })
      .slice()
      .sort(function (a, b) {
        var ta = Date.parse(a.timestamp);
        var tb = Date.parse(b.timestamp);
        if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
          return tb - ta;
        }
        if (a.timestamp !== b.timestamp) return a.timestamp < b.timestamp ? 1 : -1;
        return a.movementId < b.movementId ? 1 : -1;
      });
  }

  function nextMovementId(state) {
    var max = 2400;
    state.StockMovement.forEach(function (movement) {
      var digits = movement.movementId.replace(/\D/g, "");
      var num = Number(digits);
      if (Number.isFinite(num) && num > max) max = num;
    });
    return "MOV-" + String(max + 1).padStart(4, "0");
  }

  function nextActionId(state) {
    var max = 3000;
    if (Array.isArray(state.AgentAction)) {
      state.AgentAction.forEach(function (action) {
        var digits = action.actionId.replace(/\D/g, "");
        var num = Number(digits);
        if (Number.isFinite(num) && num > max) max = num;
      });
    }
    return "ACT-" + String(max + 1).padStart(4, "0");
  }

  /* === 5. VALIDATION & INVENTORY MUTATIONS (US-01 & US-02) === */

  function validateRegister(state, data) {
    var errors = [];
    var product = productById(state, data.productId);
    var facility = facilityById(state, data.facilityId);
    if (!product) errors.push({ id: "reg-product", hint: "reg-product-hint", message: "Choose a FoodProduct from the list." });
    if (!facility) errors.push({ id: "reg-facility", hint: "reg-facility-hint", message: "Choose a StorageFacility from the list." });

    if (product && facility) {
      var facUnit = getFacilityUnit(facility);
      if (facUnit && product.unitType !== facUnit) {
        errors.push({
          id: "reg-facility",
          hint: "reg-facility-hint",
          message: "Incompatible unitType: " + product.name + " uses " + product.unitType + ", but " + facility.name + " stores " + facUnit + "."
        });
      }
    }

    if (!data.batchNumber) {
      errors.push({ id: "reg-batch", hint: "reg-batch-hint", message: "Enter a unique batchNumber." });
    } else if (state.Batch.some(function (batch) {
      return batch.batchNumber.toLowerCase() === data.batchNumber.toLowerCase();
    })) {
      errors.push({
        id: "reg-batch",
        hint: "reg-batch-hint",
        message: "Batch number \"" + data.batchNumber + "\" already exists. batchNumber must be unique."
      });
    }

    if (data.quantity == null || !Number.isFinite(data.quantity) || data.quantity <= 0) {
      errors.push({ id: "reg-qty", hint: "reg-qty-hint", message: "Quantity must be greater than 0." });
    } else if (facility && data.quantity - freeCapacity(state, facility.facilityId) > 1e-6) {
      errors.push({
        id: "reg-qty",
        hint: "reg-qty-hint",
        message: "Quantity " + formatNumber(data.quantity) + " exceeds the " + formatNumber(freeCapacity(state, facility.facilityId)) + " remaining capacity at " + facility.name + "."
      });
    }

    if (!isValidIsoDate(data.productionDate)) {
      errors.push({ id: "reg-prod-date", hint: "reg-prod-date-hint", message: "Enter a valid productionDate." });
    }
    if (!isValidIsoDate(data.expirationDate)) {
      errors.push({ id: "reg-exp-date", hint: "reg-exp-date-hint", message: "Enter a valid expirationDate." });
    } else if (isValidIsoDate(data.productionDate) && data.expirationDate <= data.productionDate) {
      errors.push({
        id: "reg-exp-date",
        hint: "reg-exp-date-hint",
        message: "expirationDate must be strictly later than productionDate."
      });
    }

    if (data.optimalTemperature == null || !Number.isFinite(data.optimalTemperature)) {
      errors.push({ id: "reg-temp", hint: "reg-temp-hint", message: "Enter an optimalTemperature in °C." });
    }
    return errors;
  }

  function registerBatch(state, data, referenceNow) {
    var errors = validateRegister(state, data);
    if (errors.length) {
      return { ok: false, errors: errors, batch: null, movement: null };
    }
    var now = toRefDate(referenceNow);
    var batch = new Batch({
      batchNumber: data.batchNumber,
      productId: data.productId,
      facilityId: data.facilityId,
      productionDate: data.productionDate,
      expirationDate: data.expirationDate,
      quantity: roundQty(data.quantity),
      optimalTemperature: data.optimalTemperature
    });
    var movement = new StockMovement({
      movementId: nextMovementId(state),
      timestamp: now.toISOString(),
      movementType: "in",
      batchNumber: batch.batchNumber,
      facilityId: batch.facilityId,
      quantity: batch.quantity
    });
    state.Batch.push(batch);
    state.StockMovement.unshift(movement);
    return { ok: true, errors: [], batch: batch, movement: movement };
  }

  function validateDispatch(state, data, referenceNow) {
    var errors = [];
    var product = productById(state, data.productId);
    if (!product) errors.push({ id: "dis-product", hint: "dis-product-hint", message: "Choose a FoodProduct from the list." });
    var batch = data.batchNumber ? byId(state.Batch, "batchNumber", data.batchNumber) : null;
    if (!batch || batch.productId !== data.productId || batch.quantity <= 0) {
      errors.push({
        id: "dis-qty",
        hint: "dis-qty-hint",
        message: product ? "No active batch of " + product.name + " is available to dispatch." : "Select an active batch."
      });
    } else if (shelfLifeDays(batch.expirationDate, referenceNow) < 0) {
      errors.push({
        id: "dis-qty",
        hint: "dis-qty-hint",
        message: "Batch " + batch.batchNumber + " is expired and cannot be dispatched normally. Use Command Center disposal."
      });
    }
    if (data.quantity == null || !Number.isFinite(data.quantity) || data.quantity <= 0) {
      errors.push({ id: "dis-qty", hint: "dis-qty-hint", message: "Enter a dispatch quantity greater than 0." });
    } else if (batch && batch.quantity > 0 && data.quantity - batch.quantity > 1e-6) {
      errors.push({
        id: "dis-qty",
        hint: "dis-qty-hint",
        message: "Cannot dispatch " + (product ? withUnit(data.quantity, product.unitType) : formatNumber(data.quantity)) +
          ": exceeds " + (product ? withUnit(batch.quantity, product.unitType) : formatNumber(batch.quantity)) + " available in " + batch.batchNumber + "."
      });
    }
    return errors;
  }

  function dispatchFromBatch(state, data, referenceNow) {
    var errors = validateDispatch(state, data, referenceNow);
    if (errors.length) {
      return { ok: false, errors: errors, batch: null, movement: null, isCritical: false, totalRemaining: 0 };
    }
    var now = toRefDate(referenceNow);
    var batch = byId(state.Batch, "batchNumber", data.batchNumber);
    var product = productById(state, batch.productId);
    var dispatchQty = roundQty(data.quantity);
    var movement = new StockMovement({
      movementId: nextMovementId(state),
      timestamp: now.toISOString(),
      movementType: "out",
      batchNumber: batch.batchNumber,
      facilityId: batch.facilityId,
      quantity: dispatchQty
    });
    batch.quantity = roundQty(batch.quantity - dispatchQty);
    if (batch.quantity < 0.0005) batch.quantity = 0;
    state.StockMovement.unshift(movement);
    var totalRemaining = product ? productTotal(state, product.productId) : 0;
    var isCritical = product ? totalRemaining < product.criticalStockThreshold : false;
    return {
      ok: true,
      errors: [],
      batch: batch,
      movement: movement,
      isCritical: isCritical,
      totalRemaining: totalRemaining
    };
  }

  function planSplitDispatch(state, productId, totalQty, referenceNow) {
    var fefoBatches = getFefoBatchesForProduct(state, productId, referenceNow);
    var totalAvailable = roundQty(fefoBatches.reduce(function (sum, b) { return sum + b.quantity; }, 0));
    if (typeof totalQty !== "number" || !Number.isFinite(totalQty) || totalQty <= 0) {
      return { ok: false, allocations: [], shortfall: 0, totalAvailable: totalAvailable };
    }
    var remaining = roundQty(totalQty);
    var allocations = [];
    for (var i = 0; i < fefoBatches.length && remaining > 0; i += 1) {
      var batch = fefoBatches[i];
      var take = roundQty(Math.min(batch.quantity, remaining));
      if (take > 0) {
        allocations.push({
          batchNumber: batch.batchNumber,
          facilityId: batch.facilityId,
          expirationDate: batch.expirationDate,
          quantity: take
        });
        remaining = roundQty(remaining - take);
      }
    }
    return {
      ok: remaining <= 1e-6,
      allocations: allocations,
      shortfall: remaining > 1e-6 ? remaining : 0,
      totalAvailable: totalAvailable
    };
  }

  /* === 6. FRESHNESS AGENT & COMMAND CENTER (US-03 & US-04) === */

  function clampScore(value, min, max) {
    return Math.min(max, Math.max(min, Math.round(value)));
  }

  function evaluateBatchRisk(ctx) {
    var batch = ctx.batch;
    var product = ctx.product;
    var facility = ctx.facility;
    var daysLeft = ctx.daysLeft;
    var daysToSellOut = ctx.daysToSellOut;
    var consumptionRate = ctx.consumptionRate;
    var maxStationTemp = ctx.maxStationTemp;
    var maxHumidity = ctx.maxHumidity;
    var tempDeviation = ctx.tempDeviation;
    var highHumidity = ctx.highHumidity;

    var productLabel = product ? product.name : batch.productId;
    var unit = product ? product.unitType : "units";
    var facilityLabel = facility ? facility.name : batch.facilityId;
    var velocityText = consumptionRate > 0
      ? "Sell-out takes ~" + daysToSellOut + " d at " + formatNumber(consumptionRate) + " " + unit + "/day."
      : "No daily consumption rate configured.";
    var sensorText = "Max sensor at " + facilityLabel + ": " + maxStationTemp + " °C vs " +
      batch.optimalTemperature + " °C optimal (+" + tempDeviation + " °C deviation), humidity " + maxHumidity + "%.";

    if (daysLeft < 0) {
      return {
        actionType: "spoiled food disposal",
        urgencyLevel: "high",
        riskScore: 100,
        recommendation: "Dispose " + formatNumber(batch.quantity) + " " + unit + " of spoiled " + productLabel + " and log wasted movement",
        reasoning: "Expired " + Math.abs(daysLeft) + " day(s) ago on " + batch.expirationDate + ". " + sensorText
      };
    }

    if (daysToSellOut > daysLeft || (daysLeft <= 3 && tempDeviation >= 2)) {
      var highScore = clampScore(75 + tempDeviation * 2 + Math.max(0, daysToSellOut - daysLeft) * 3 + (highHumidity ? 4 : 0), 75, 95);
      if (daysLeft <= 2) {
        return {
          actionType: "processing route",
          urgencyLevel: "high",
          riskScore: highScore,
          recommendation: "Route " + formatNumber(batch.quantity) + " " + unit + " of " + productLabel + " to industrial processing (paste/canning)",
          reasoning: "Only " + daysLeft + " day(s) left before expiry. " + velocityText + " " + sensorText
        };
      }
      return {
        actionType: "discount promotion",
        urgencyLevel: "high",
        riskScore: highScore,
        recommendation: "List for quick sale at 25% discount",
        reasoning: daysLeft + " day(s) remaining vs " + daysToSellOut + " d to sell out. " + velocityText + " " + sensorText
      };
    }

    if (daysLeft <= 5 || tempDeviation >= 2 || highHumidity) {
      var medScore = clampScore(45 + tempDeviation * 4 + (daysLeft <= 5 ? (6 - daysLeft) * 3 : 0) + (highHumidity ? 6 : 0), 45, 74);
      if (tempDeviation >= 2) {
        return {
          actionType: "priority dispatch",
          urgencyLevel: "medium",
          riskScore: medScore,
          recommendation: "Prioritize outbound dispatch from " + facilityLabel + " before thermal quality loss",
          reasoning: daysLeft + " day(s) remaining. " + velocityText + " " + sensorText
        };
      }
      return {
        actionType: "discount promotion",
        urgencyLevel: "medium",
        riskScore: medScore,
        recommendation: "List for quick sale at 15% discount",
        reasoning: daysLeft + " day(s) remaining. " + velocityText + " " + sensorText
      };
    }

    return null;
  }

  function analyzeBatches(state, referenceNow) {
    if (!state.FreshnessAgent || typeof state.FreshnessAgent.analyzeBatches !== "function") {
      state.FreshnessAgent = new FreshnessAgent(state.FreshnessAgent || {});
    }
    return state.FreshnessAgent.analyzeBatches(state, referenceNow);
  }

  function updateSensorStation(state, stationId, readings, referenceNow) {
    var station = byId(state.SensorStation, "stationId", stationId);
    if (!station) return null;
    var now = toRefDate(referenceNow);
    if (typeof readings.currentTemperature === "number" && Number.isFinite(readings.currentTemperature)) {
      station.currentTemperature = roundQty(readings.currentTemperature);
    }
    if (typeof readings.currentHumidity === "number" && Number.isFinite(readings.currentHumidity)) {
      station.currentHumidity = roundQty(readings.currentHumidity);
    }
    station.lastMeasurementTime = now.toISOString();
    return station;
  }

  function extractDiscountPercent(recommendation) {
    if (typeof recommendation === "string") {
      var match = recommendation.match(/(\d+)\s*%/);
      if (match) return Number(match[1]);
    }
    return 25;
  }

  function approveAgentAction(state, actionId, referenceNow) {
    var action = byId(state.AgentAction, "actionId", actionId);
    if (!action || action.approvalStatus !== "pending") {
      return { ok: false, action: action || null, movement: null };
    }
    var batch = byId(state.Batch, "batchNumber", action.batchNumber);
    if (!batch) {
      return { ok: false, action: action, movement: null };
    }
    var now = toRefDate(referenceNow);

    action.snapshot = {
      quantity: batch.quantity,
      discountPercent: typeof batch.discountPercent === "number" ? batch.discountPercent : null,
      routingStatus: typeof batch.routingStatus === "string" ? batch.routingStatus : null,
      priorityDispatch: Boolean(batch.priorityDispatch),
      movementId: null
    };
    action.approvalStatus = "approved";

    var movement = null;
    if (action.actionType === "spoiled food disposal") {
      var disposedQty = roundQty(batch.quantity);
      if (disposedQty > 0) {
        batch.quantity = 0;
        movement = new StockMovement({
          movementId: nextMovementId(state),
          timestamp: now.toISOString(),
          movementType: "wasted",
          batchNumber: batch.batchNumber,
          facilityId: batch.facilityId,
          quantity: disposedQty
        });
        state.StockMovement.unshift(movement);
        action.snapshot.movementId = movement.movementId;
      }
    } else if (action.actionType === "discount promotion") {
      batch.discountPercent = extractDiscountPercent(action.recommendation);
    } else if (action.actionType === "processing route") {
      var routedQty = roundQty(batch.quantity);
      batch.routingStatus = "Routed to Processing";
      if (routedQty > 0) {
        batch.quantity = 0;
        movement = new StockMovement({
          movementId: nextMovementId(state),
          timestamp: now.toISOString(),
          movementType: "out",
          batchNumber: batch.batchNumber,
          facilityId: batch.facilityId,
          quantity: routedQty
        });
        state.StockMovement.unshift(movement);
        action.snapshot.movementId = movement.movementId;
      }
    } else if (action.actionType === "priority dispatch") {
      batch.priorityDispatch = true;
      batch.routingStatus = "Priority Dispatch";
    }

    return { ok: true, action: action, movement: movement };
  }

  function rejectAgentAction(state, actionId) {
    var action = byId(state.AgentAction, "actionId", actionId);
    if (!action || action.approvalStatus !== "pending") {
      return { ok: false, action: action || null };
    }
    action.snapshot = null;
    action.approvalStatus = "rejected";
    return { ok: true, action: action };
  }

  function undoAgentAction(state, actionId) {
    var action = byId(state.AgentAction, "actionId", actionId);
    if (!action || (action.approvalStatus !== "approved" && action.approvalStatus !== "rejected")) {
      return { ok: false, action: action || null };
    }

    if (action.approvalStatus === "approved" && action.snapshot) {
      var batch = byId(state.Batch, "batchNumber", action.batchNumber);
      if (batch) {
        batch.quantity = action.snapshot.quantity;
        if (action.snapshot.discountPercent != null) {
          batch.discountPercent = action.snapshot.discountPercent;
        } else {
          delete batch.discountPercent;
        }
        if (action.snapshot.routingStatus != null) {
          batch.routingStatus = action.snapshot.routingStatus;
        } else {
          delete batch.routingStatus;
        }
        if (action.snapshot.priorityDispatch) {
          batch.priorityDispatch = true;
        } else {
          delete batch.priorityDispatch;
        }
      }
      if (action.snapshot.movementId) {
        state.StockMovement = state.StockMovement.filter(function (m) {
          return m.movementId !== action.snapshot.movementId;
        });
      }
    }

    action.approvalStatus = "reverted";
    return { ok: true, action: action };
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    LEGACY_STORAGE_KEY: LEGACY_STORAGE_KEY,
    StorageFacility: StorageFacility,
    FoodProduct: FoodProduct,
    Batch: Batch,
    StockMovement: StockMovement,
    SensorStation: SensorStation,
    FreshnessAgent: FreshnessAgent,
    AgentAction: AgentAction,
    getFacilityUnit: getFacilityUnit,
    toRefDate: toRefDate,
    isoDateOffset: isoDateOffset,
    isoTimestampOffset: isoTimestampOffset,
    isValidIsoDate: isValidIsoDate,
    shelfLifeDays: shelfLifeDays,
    roundQty: roundQty,
    formatNumber: formatNumber,
    withUnit: withUnit,
    buildSeedState: buildSeedState,
    normalizeLedgerShape: normalizeLedgerShape,
    migrateSprint1ToSprint2: migrateSprint1ToSprint2,
    byId: byId,
    productById: productById,
    facilityById: facilityById,
    occupiedCapacity: occupiedCapacity,
    freeCapacity: freeCapacity,
    activeBatches: activeBatches,
    getFefoBatchesForProduct: getFefoBatchesForProduct,
    fefoBatchNumber: fefoBatchNumber,
    fefoPrioritySet: fefoPrioritySet,
    productTotal: productTotal,
    criticalProducts: criticalProducts,
    auditMovements: auditMovements,
    nextMovementId: nextMovementId,
    nextActionId: nextActionId,
    validateRegister: validateRegister,
    registerBatch: registerBatch,
    validateDispatch: validateDispatch,
    dispatchFromBatch: dispatchFromBatch,
    planSplitDispatch: planSplitDispatch,
    analyzeBatches: analyzeBatches,
    updateSensorStation: updateSensorStation,
    approveAgentAction: approveAgentAction,
    rejectAgentAction: rejectAgentAction,
    undoAgentAction: undoAgentAction
  };
}));
