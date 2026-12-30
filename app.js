(function () {
  "use strict";

  var STORAGE_KEY = "agristock.sprint1.v1";

  /* === 1. STRICT DOMAIN MODEL (MANDATORY NAMING) === */
  class StorageFacility {
    constructor(data) {
      this.facilityId = data.facilityId;
      this.name = data.name;
      this.address = data.address;
      this.totalCapacity = data.totalCapacity;
      this.facilityType = data.facilityType;
    }
  }

  class FoodProduct {
    constructor(data) {
      this.productId = data.productId;
      this.name = data.name;
      this.category = data.category;
      this.unitType = data.unitType;
      this.criticalStockThreshold = data.criticalStockThreshold;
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

  function isoDateOffset(offsetDays) {
    var now = new Date();
    var utc = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays));
    return utc.toISOString().slice(0, 10);
  }

  function isoTimestampOffset(offsetDays, hourUtc, minuteUtc) {
    var now = new Date();
    var utc = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays, hourUtc, minuteUtc, 0));
    return utc.toISOString();
  }

  function buildSeedState() {
    var facilities = [
      new StorageFacility({
        facilityId: "FAC-01",
        name: "Antalya Cold Store",
        address: "1. Cadde, Döşemealtı OSB, Antalya",
        totalCapacity: 8000,
        facilityType: "Cold Storage"
      }),
      new StorageFacility({
        facilityId: "FAC-02",
        name: "Konya Grain Shed",
        address: "Ankara Yolu, Selçuklu, Konya",
        totalCapacity: 120,
        facilityType: "Dry Warehouse"
      })
    ];

    var products = [
      new FoodProduct({
        productId: "PRD-01",
        name: "Roma tomato",
        category: "Fresh Vegetables",
        unitType: "kg",
        criticalStockThreshold: 1100
      }),
      new FoodProduct({
        productId: "PRD-02",
        name: "Durum wheat",
        category: "Grains",
        unitType: "ton",
        criticalStockThreshold: 8
      }),
      new FoodProduct({
        productId: "PRD-03",
        name: "Strained yoghurt",
        category: "Dairy",
        unitType: "kg",
        criticalStockThreshold: 500
      })
    ];

    var batches = [
      new Batch({
        batchNumber: "B-TOM-1017",
        productId: "PRD-01",
        facilityId: "FAC-01",
        productionDate: isoDateOffset(-4),
        expirationDate: isoDateOffset(3),
        quantity: 420,
        optimalTemperature: 8
      }),
      new Batch({
        batchNumber: "B-YOG-1119",
        productId: "PRD-03",
        facilityId: "FAC-01",
        productionDate: isoDateOffset(-3),
        expirationDate: isoDateOffset(5),
        quantity: 620,
        optimalTemperature: 4
      }),
      new Batch({
        batchNumber: "B-TOM-0228",
        productId: "PRD-01",
        facilityId: "FAC-01",
        productionDate: isoDateOffset(-12),
        expirationDate: isoDateOffset(14),
        quantity: 860,
        optimalTemperature: 8
      }),
      new Batch({
        batchNumber: "B-WHT-1102",
        productId: "PRD-02",
        facilityId: "FAC-02",
        productionDate: isoDateOffset(-42),
        expirationDate: isoDateOffset(230),
        quantity: 18,
        optimalTemperature: 15
      })
    ];

    var movements = [
      new StockMovement({
        movementId: "MOV-2404",
        timestamp: isoTimestampOffset(-3, 6, 20),
        movementType: "in",
        batchNumber: "B-YOG-1119",
        facilityId: "FAC-01",
        quantity: 620
      }),
      new StockMovement({
        movementId: "MOV-2403",
        timestamp: isoTimestampOffset(-4, 5, 45),
        movementType: "in",
        batchNumber: "B-TOM-1017",
        facilityId: "FAC-01",
        quantity: 420
      }),
      new StockMovement({
        movementId: "MOV-2402",
        timestamp: isoTimestampOffset(-12, 7, 10),
        movementType: "in",
        batchNumber: "B-TOM-0228",
        facilityId: "FAC-01",
        quantity: 860
      }),
      new StockMovement({
        movementId: "MOV-2401",
        timestamp: isoTimestampOffset(-42, 9, 0),
        movementType: "in",
        batchNumber: "B-WHT-1102",
        facilityId: "FAC-02",
        quantity: 18
      })
    ];

    return {
      StorageFacility: facilities,
      FoodProduct: products,
      Batch: batches,
      StockMovement: movements
    };
  }

  var state = null;
  var loadError = null;
  var ui = { productId: "PRD-01", batchNumber: "B-TOM-1017" };

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function isValidIsoDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var parts = value.split("-").map(Number);
    var dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return dt.getUTCFullYear() === parts[0] &&
      dt.getUTCMonth() === parts[1] - 1 &&
      dt.getUTCDate() === parts[2];
  }

  function normalizeLedgerShape(raw) {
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

    return {
      StorageFacility: facilities.map(function (item) { return new StorageFacility(item); }),
      FoodProduct: products.map(function (item) { return new FoodProduct(item); }),
      Batch: batches.map(function (item) { return new Batch(item); }),
      StockMovement: movements.map(function (item) { return new StockMovement(item); })
    };
  }

  function loadLedger() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { state: buildSeedState(), error: null };
      var parsed = JSON.parse(raw);
      var normalized = normalizeLedgerShape(parsed);
      if (!normalized) return { state: null, error: "The saved ledger has an unexpected shape." };
      return { state: normalized, error: null };
    } catch (err) {
      return { state: null, error: "The saved ledger could not be read." };
    }
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (err) {
      return false;
    }
  }

  function byId(list, key, id) {
    for (var i = 0; i < list.length; i += 1) {
      if (list[i][key] === id) return list[i];
    }
    return null;
  }

  function productById(productId) {
    return state ? byId(state.FoodProduct, "productId", productId) : null;
  }

  function facilityById(facilityId) {
    return state ? byId(state.StorageFacility, "facilityId", facilityId) : null;
  }

  function roundQty(value) {
    return Math.round(value * 1000) / 1000;
  }

  function formatNumber(value) {
    return Number(value).toLocaleString("en-GB", { maximumFractionDigits: 3 });
  }

  function formatDate(iso) {
    var parts = iso.split("-");
    var month = MONTHS[Number(parts[1]) - 1] || parts[1];
    return Number(parts[2]) + " " + month + " " + parts[0];
  }

  function formatTimestamp(iso) {
    var date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).format(date);
  }

  function withUnit(amount, unit) {
    return formatNumber(amount) + "\u00a0" + unit;
  }

  function shelfLifeDays(expirationDate) {
    var now = new Date();
    var start = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    var parts = expirationDate.split("-").map(Number);
    var exp = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    return Math.round((exp - start) / 86400000);
  }

  function daysLabel(days) {
    if (days < 0) return "Expired (" + Math.abs(days) + "\u00a0d ago)";
    if (days === 0) return "Today";
    if (days === 1) return "1\u00a0day";
    return days + "\u00a0days";
  }

  function occupiedCapacity(facilityId) {
    return roundQty(state.Batch.reduce(function (sum, batch) {
      return batch.facilityId === facilityId ? sum + batch.quantity : sum;
    }, 0));
  }

  function freeCapacity(facilityId) {
    var facility = facilityById(facilityId);
    if (!facility) return 0;
    return roundQty(Math.max(0, facility.totalCapacity - occupiedCapacity(facilityId)));
  }

  function activeBatches() {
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

  function getFefoBatchesForProduct(productId) {
    return activeBatches().filter(function (batch) {
      return batch.productId === productId;
    });
  }

  function fefoBatchNumber(productId) {
    var match = getFefoBatchesForProduct(productId)[0];
    return match ? match.batchNumber : null;
  }

  function fefoPrioritySet() {
    var seen = {};
    var ids = {};
    activeBatches().forEach(function (batch) {
      if (seen[batch.productId]) return;
      seen[batch.productId] = true;
      ids[batch.batchNumber] = true;
    });
    return ids;
  }

  function productTotal(productId) {
    return roundQty(state.Batch.reduce(function (sum, batch) {
      return batch.productId === productId ? sum + batch.quantity : sum;
    }, 0));
  }

  function criticalProducts() {
    if (!state) return [];
    return state.FoodProduct.filter(function (product) {
      return productTotal(product.productId) < product.criticalStockThreshold;
    });
  }

  function auditMovements() {
    return state.StockMovement
      .filter(function (movement) {
        return movement.movementType === "in" || movement.movementType === "out";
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

  function nextMovementId() {
    var max = 2400;
    state.StockMovement.forEach(function (movement) {
      var digits = movement.movementId.replace(/\D/g, "");
      var num = Number(digits);
      if (Number.isFinite(num) && num > max) max = num;
    });
    return "MOV-" + String(max + 1).padStart(4, "0");
  }

  function readNumber(value) {
    if (typeof value !== "string" || value.trim() === "") return null;
    var num = Number(value);
    return Number.isFinite(num) ? num : null;
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function cell(label, content, className, valueClass) {
    var td = document.createElement("td");
    td.dataset.label = label;
    if (className) td.className = className;
    var span = document.createElement("span");
    if (valueClass) span.className = valueClass;
    if (content instanceof Node) span.append(content);
    else span.textContent = content == null ? "" : String(content);
    td.append(span);
    return td;
  }

  function setBusy(id, busy) {
    var region = document.getElementById(id);
    if (region) region.setAttribute("aria-busy", busy ? "true" : "false");
  }

  function showOnly(prefix, mode) {
    var loading = document.getElementById(prefix + "-loading");
    var empty = document.getElementById(prefix + "-empty");
    var error = document.getElementById(prefix + "-error");
    var table = document.getElementById(prefix + "-table-wrap");
    if (loading) loading.hidden = mode !== "loading";
    if (empty) empty.hidden = mode !== "empty";
    if (error) error.hidden = mode !== "error";
    if (table) table.hidden = mode !== "full";
    setBusy(prefix + "-region", mode === "loading");
  }

  function setFormsEnabled(enabled) {
    ["register-fields", "dispatch-fields"].forEach(function (id) {
      var fieldset = document.getElementById(id);
      if (fieldset) fieldset.disabled = !enabled;
    });
  }

  function setAlert(id, message) {
    var node = document.getElementById(id);
    if (!node) return;
    if (!message) {
      node.textContent = "";
      node.hidden = true;
      return;
    }
    node.textContent = message;
    node.hidden = false;
  }

  function setStatus(id, message, isWarning) {
    var node = document.getElementById(id);
    if (!node) return;
    node.textContent = message || "";
    node.classList.toggle("is-warning", Boolean(isWarning));
  }

  function hint(id, message, isError) {
    var node = document.getElementById(id);
    if (!node) return;
    node.textContent = message || "";
    node.classList.toggle("is-error", Boolean(isError));
  }

  function markInvalid(input, isInvalid) {
    if (!input) return;
    if (isInvalid) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }

  function syncSelectOptions() {
    if (!state) return;
    var regProduct = document.getElementById("reg-product");
    var disProduct = document.getElementById("dis-product");
    var regFacility = document.getElementById("reg-facility");

    [regProduct, disProduct].forEach(function (select) {
      if (!select) return;
      var previous = select.value;
      select.replaceChildren();
      state.FoodProduct.forEach(function (product) {
        var opt = document.createElement("option");
        opt.value = product.productId;
        opt.textContent = product.productId + " \u00b7 " + product.name;
        select.append(opt);
      });
      if (productById(previous)) select.value = previous;
    });

    if (disProduct && productById(ui.productId)) {
      disProduct.value = ui.productId;
    }

    if (regFacility) {
      var prevFac = regFacility.value;
      regFacility.replaceChildren();
      state.StorageFacility.forEach(function (facility) {
        var opt = document.createElement("option");
        opt.value = facility.facilityId;
        opt.textContent = facility.facilityId + " \u00b7 " + facility.name;
        regFacility.append(opt);
      });
      if (facilityById(prevFac)) regFacility.value = prevFac;
    }
  }

  function renderPlates() {
    var container = document.getElementById("facility-plates");
    if (!container || !state) return;
    container.replaceChildren();
    state.StorageFacility.forEach(function (facility) {
      var free = freeCapacity(facility.facilityId);
      var used = occupiedCapacity(facility.facilityId);
      var pct = facility.totalCapacity > 0
        ? Math.min(100, Math.max(0, Math.round((used / facility.totalCapacity) * 100)))
        : 0;

      var plate = el("div", "plate");
      var nameLine = el("p", "plate-name");
      nameLine.append(el("span", "plate-id", facility.facilityId), document.createTextNode(" " + facility.name));

      var figLine = el("p", "plate-figure");
      var fig = el("span", "figure", formatNumber(free));
      fig.id = "free-" + facility.facilityId;
      var unit = el("span", "plate-unit", "free of " + formatNumber(facility.totalCapacity) + " (" + formatNumber(used) + " used)");
      figLine.append(fig, unit);

      var meta = el("p", "plate-meta", facility.facilityType + " \u00b7 " + facility.address);

      var bar = el("div", "plate-bar");
      bar.setAttribute("aria-hidden", "true");
      var fill = el("div", "plate-bar-fill");
      fill.style.width = pct + "%";
      bar.append(fill);

      plate.append(nameLine, figLine, meta, bar);
      container.append(plate);
    });
  }

  function renderProductStrip() {
    var strip = document.getElementById("product-strip");
    if (!strip || !state) return;
    strip.replaceChildren();
    state.FoodProduct.forEach(function (product) {
      var total = productTotal(product.productId);
      var isCritical = total < product.criticalStockThreshold;

      var card = el("div", isCritical ? "product-card is-critical" : "product-card");
      var top = el("div", "product-card-top");
      top.append(
        el("span", "product-card-id", product.productId + " \u00b7 " + product.category),
        el("span", "product-card-status", isCritical ? "Critical Stock" : "Normal")
      );
      var name = el("p", "product-card-name", product.name);
      var qty = el(
        "p",
        "product-card-qty",
        withUnit(total, product.unitType) + " total \u00b7 threshold " + withUnit(product.criticalStockThreshold, product.unitType)
      );

      card.append(top, name, qty);
      strip.append(card);
    });
  }

  function renderCritical() {
    var banner = document.getElementById("critical");
    var list = document.getElementById("critical-list");
    if (!banner || !list) return;
    list.replaceChildren();
    var products = criticalProducts();
    if (!products.length) {
      banner.hidden = true;
      syncNavHeight();
      return;
    }
    products.forEach(function (product) {
      var remaining = productTotal(product.productId);
      var line = el("p", "critical-line");
      var badgeNode = el("span", "critical-badge", "Critical Stock Alert");
      var text = document.createTextNode(
        product.name + " (" + product.productId + ") fell below threshold: " +
        withUnit(remaining, product.unitType) + " remaining vs " +
        withUnit(product.criticalStockThreshold, product.unitType) + " threshold."
      );
      line.append(badgeNode, text);
      list.append(line);
    });
    banner.hidden = false;
    syncNavHeight();
  }

  function badge() {
    return el("span", "badge", "FEFO Priority / Dispatch First");
  }

  function renderBatches() {
    if (loadError) {
      showOnly("batch", "error");
      var error = document.getElementById("batch-error-text");
      if (error) error.textContent = loadError + " Restore the sample stock to continue.";
      return;
    }
    var rows = activeBatches();
    if (!rows.length) {
      showOnly("batch", "empty");
      return;
    }
    var body = document.getElementById("batch-tbody");
    var priority = fefoPrioritySet();
    body.replaceChildren();
    rows.forEach(function (batch) {
      var product = productById(batch.productId);
      var facility = facilityById(batch.facilityId);
      var days = shelfLifeDays(batch.expirationDate);
      var tr = document.createElement("tr");
      tr.dataset.batch = batch.batchNumber;
      tr.dataset.product = batch.productId;
      if (days <= 5) {
        tr.className = "is-soon";
        tr.dataset.soon = "true";
      }
      if (priority[batch.batchNumber]) tr.dataset.fefo = "true";

      var prodTime = document.createElement("time");
      prodTime.dateTime = batch.productionDate;
      prodTime.textContent = formatDate(batch.productionDate);

      var expTime = document.createElement("time");
      expTime.dateTime = batch.expirationDate;
      expTime.textContent = formatDate(batch.expirationDate);

      tr.append(
        cell("Batch Number", batch.batchNumber),
        cell("Product", product ? product.name : batch.productId),
        cell("Facility", facility ? facility.name : batch.facilityId),
        cell("Produced", prodTime),
        cell("Expires", expTime),
        cell("Shelf Life", daysLabel(days), "num", "days"),
        cell("Quantity", product ? withUnit(batch.quantity, product.unitType) : formatNumber(batch.quantity), "num"),
        cell("Opt. Temp", batch.optimalTemperature + "\u00a0°C", "num"),
        cell("FEFO Status", priority[batch.batchNumber] ? badge() : "")
      );
      body.append(tr);
    });
    showOnly("batch", "full");
  }

  function renderAudit() {
    if (loadError) {
      showOnly("audit", "error");
      var error = document.getElementById("audit-error-text");
      if (error) error.textContent = "The audit log waits until the ledger is restored.";
      return;
    }
    var rows = auditMovements();
    if (!rows.length) {
      showOnly("audit", "empty");
      return;
    }
    var body = document.getElementById("audit-tbody");
    body.replaceChildren();
    rows.forEach(function (movement) {
      var batch = byId(state.Batch, "batchNumber", movement.batchNumber);
      var product = batch ? productById(batch.productId) : null;
      var facility = facilityById(movement.facilityId);
      var tr = document.createElement("tr");
      var time = document.createElement("time");
      time.dateTime = movement.timestamp;
      time.textContent = formatTimestamp(movement.timestamp);
      var typeBadge = el(
        "span",
        "move-type " + (movement.movementType === "in" ? "move-in" : "move-out"),
        movement.movementType
      );

      tr.append(
        cell("Movement ID", movement.movementId),
        cell("Timestamp", time),
        cell("Type", typeBadge),
        cell("Product", product ? product.name : "—"),
        cell("Batch Number", movement.batchNumber),
        cell("Facility", facility ? facility.name : movement.facilityId),
        cell("Quantity", product ? withUnit(movement.quantity, product.unitType) : formatNumber(movement.quantity), "num")
      );
      body.append(tr);
    });
    showOnly("audit", "full");
  }

  function renderDispatchLots() {
    var host = document.getElementById("dispatch-lots");
    if (!host) return;
    host.replaceChildren();
    if (!state) {
      host.append(el("p", "hint", "Lots appear when the ledger is restored."));
      return;
    }
    var product = productById(ui.productId);
    var rows = getFefoBatchesForProduct(ui.productId);
    if (!rows.length) {
      ui.batchNumber = null;
      host.append(el("p", "hint", product
        ? "No active batch of " + product.name + ". Register a batch before dispatch."
        : "Choose a FoodProduct."));
      updateDispatchHint();
      return;
    }
    if (!rows.some(function (batch) { return batch.batchNumber === ui.batchNumber; })) {
      ui.batchNumber = rows[0].batchNumber;
    }
    rows.forEach(function (batch, index) {
      var facility = facilityById(batch.facilityId);
      var days = shelfLifeDays(batch.expirationDate);
      var label = document.createElement("label");
      label.className = "lot";
      var input = document.createElement("input");
      input.type = "radio";
      input.name = "batchNumber";
      input.value = batch.batchNumber;
      input.checked = batch.batchNumber === ui.batchNumber;
      var copy = document.createElement("span");
      copy.append(el("span", "lot-id", batch.batchNumber));
      copy.append(el("span", "lot-meta", "Expires " + formatDate(batch.expirationDate) + " (" + daysLabel(days) + ")"));
      copy.append(el("span", "lot-meta", (product ? withUnit(batch.quantity, product.unitType) : formatNumber(batch.quantity)) +
        " at " + (facility ? facility.name : batch.facilityId)));
      if (index === 0) copy.append(badge());
      label.append(input, copy);
      host.append(label);
    });
    updateDispatchHint();
  }

  function updateDispatchHint() {
    var product = state ? productById(ui.productId) : null;
    var select = document.getElementById("dis-product");
    if (select && product && select.value !== ui.productId) select.value = ui.productId;
    if (!state || !product) {
      hint("dis-product-hint", "Active batches of this FoodProduct, earliest expiration first.", false);
      hint("dis-qty-hint", "Enter the quantity to dispatch from the selected batch.", false);
      return;
    }
    hint("dis-product-hint", product.category + ", sorted earliest expiration first.", false);
    var batch = ui.batchNumber ? byId(state.Batch, "batchNumber", ui.batchNumber) : null;
    if (!batch || batch.quantity <= 0 || batch.productId !== ui.productId) {
      hint("dis-qty-hint", "No active batch available to dispatch.", false);
      return;
    }
    hint("dis-qty-hint", "Up to " + withUnit(batch.quantity, product.unitType) + " available in " + batch.batchNumber + ".", false);
  }

  function updateRegisterHints() {
    var productSelect = document.getElementById("reg-product");
    var facilitySelect = document.getElementById("reg-facility");
    var product = productSelect ? productById(productSelect.value) : null;
    var facility = facilitySelect ? facilityById(facilitySelect.value) : null;
    if (product) {
      hint("reg-product-hint", product.category + ", unitType " + product.unitType + ".", false);
      hint("reg-qty-hint", "Greater than 0, in " + product.unitType + ".", false);
    }
    if (facility && state) {
      hint(
        "reg-facility-hint",
        facility.facilityType + ". " + formatNumber(freeCapacity(facility.facilityId)) + " free of " + formatNumber(facility.totalCapacity) + ".",
        false
      );
    } else if (facility) {
      hint("reg-facility-hint", facility.facilityType + ".", false);
    }
    hint("reg-batch-hint", "Must be unique.", false);
    hint("reg-prod-date-hint", "Date the batch was produced.", false);
    hint("reg-exp-date-hint", "Strictly later than production date.", false);
    hint("reg-temp-hint", "°C (negative values allowed).", false);
  }

  function render() {
    syncSelectOptions();
    renderPlates();
    renderProductStrip();
    renderCritical();
    renderBatches();
    renderAudit();
    renderDispatchLots();
    updateRegisterHints();
    setFormsEnabled(!loadError);
    syncTableA11y();
  }

  function syncUrl() {
    try {
      var url = new URL(window.location.href);
      url.searchParams.set("product", ui.productId);
      if (ui.batchNumber) url.searchParams.set("batch", ui.batchNumber);
      else url.searchParams.delete("batch");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    } catch (err) {
      // Ignore history errors when opened under restricted file:// contexts.
    }
  }

  function readUrl() {
    try {
      var params = new URLSearchParams(window.location.search);
      var product = params.get("product");
      if (product && productById(product)) ui.productId = product;
      var batch = params.get("batch");
      var fefo = state ? fefoBatchNumber(ui.productId) : "B-TOM-1017";
      if (batch && state && state.Batch.some(function (item) {
        return item.batchNumber === batch && item.productId === ui.productId && item.quantity > 0;
      })) {
        ui.batchNumber = batch;
      } else {
        ui.batchNumber = fefo;
      }
    } catch (err) {
      ui.batchNumber = state ? fefoBatchNumber(ui.productId) : null;
    }
  }

  function clearRegisterErrors() {
    ["reg-product", "reg-facility", "reg-batch", "reg-qty", "reg-prod-date", "reg-exp-date", "reg-temp"].forEach(function (id) {
      markInvalid(document.getElementById(id), false);
    });
    setAlert("register-alert", "");
    updateRegisterHints();
  }

  function clearDispatchErrors() {
    markInvalid(document.getElementById("dis-product"), false);
    markInvalid(document.getElementById("dis-qty"), false);
    setAlert("dispatch-alert", "");
    updateDispatchHint();
  }

  function applyFieldErrors(pairs) {
    var first = null;
    pairs.forEach(function (pair) {
      var input = document.getElementById(pair.id);
      markInvalid(input, true);
      hint(pair.hint, pair.message, true);
      if (!first) first = input;
    });
    return first;
  }

  function validateRegister(data) {
    var errors = [];
    var product = productById(data.productId);
    var facility = facilityById(data.facilityId);
    if (!product) errors.push({ id: "reg-product", hint: "reg-product-hint", message: "Choose a FoodProduct from the list." });
    if (!facility) errors.push({ id: "reg-facility", hint: "reg-facility-hint", message: "Choose a StorageFacility from the list." });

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

    if (data.quantity == null || data.quantity <= 0) {
      errors.push({ id: "reg-qty", hint: "reg-qty-hint", message: "Quantity must be greater than 0." });
    } else if (facility && data.quantity - freeCapacity(facility.facilityId) > 1e-6) {
      errors.push({
        id: "reg-qty",
        hint: "reg-qty-hint",
        message: "Quantity " + formatNumber(data.quantity) + " exceeds the " + formatNumber(freeCapacity(facility.facilityId)) + " remaining capacity at " + facility.name + "."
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

    if (data.optimalTemperature == null) {
      errors.push({ id: "reg-temp", hint: "reg-temp-hint", message: "Enter an optimalTemperature in °C." });
    }
    return errors;
  }

  function registerBatch(data) {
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
      movementId: nextMovementId(),
      timestamp: new Date().toISOString(),
      movementType: "in",
      batchNumber: batch.batchNumber,
      facilityId: batch.facilityId,
      quantity: batch.quantity
    });
    state.Batch.push(batch);
    state.StockMovement.unshift(movement);
    var kept = persist();
    if (batch.productId === ui.productId) {
      ui.batchNumber = fefoBatchNumber(ui.productId);
    }
    render();
    syncUrl();
    var sentence = "Batch " + batch.batchNumber + " registered. Inbound StockMovement " + movement.movementId + " (\"in\") recorded.";
    setStatus("register-status", kept ? sentence : sentence + " Storage unavailable in this browser.", false);
  }

  function validateDispatch(data) {
    var errors = [];
    var product = productById(data.productId);
    if (!product) errors.push({ id: "dis-product", hint: "dis-product-hint", message: "Choose a FoodProduct from the list." });
    var batch = data.batchNumber ? byId(state.Batch, "batchNumber", data.batchNumber) : null;
    if (!batch || batch.productId !== data.productId || batch.quantity <= 0) {
      errors.push({
        id: "dis-qty",
        hint: "dis-qty-hint",
        message: product ? "No active batch of " + product.name + " is available to dispatch." : "Select an active batch."
      });
    }
    if (data.quantity == null || data.quantity <= 0) {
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

  function dispatchFromBatch(data) {
    var batch = byId(state.Batch, "batchNumber", data.batchNumber);
    var product = productById(batch.productId);
    var dispatchQty = roundQty(data.quantity);
    var movement = new StockMovement({
      movementId: nextMovementId(),
      timestamp: new Date().toISOString(),
      movementType: "out",
      batchNumber: batch.batchNumber,
      facilityId: batch.facilityId,
      quantity: dispatchQty
    });
    batch.quantity = roundQty(batch.quantity - dispatchQty);
    if (batch.quantity < 0.0005) batch.quantity = 0;
    state.StockMovement.unshift(movement);
    var kept = persist();
    ui.batchNumber = fefoBatchNumber(ui.productId);
    render();
    syncUrl();

    var left = product ? withUnit(batch.quantity, product.unitType) : formatNumber(batch.quantity);
    var totalRemaining = product ? productTotal(product.productId) : 0;
    var isCritical = product ? totalRemaining < product.criticalStockThreshold : false;
    var sentence = withUnit(dispatchQty, product ? product.unitType : "") + " dispatched from " + batch.batchNumber +
      ". Outbound StockMovement " + movement.movementId + " (\"out\") logged. " + left + " remains in batch.";
    if (isCritical && product) {
      sentence += " CRITICAL STOCK ALERT: " + product.name + " total stock is now " +
        withUnit(totalRemaining, product.unitType) + " (below " +
        withUnit(product.criticalStockThreshold, product.unitType) + " threshold).";
    }
    if (!kept) sentence += " Storage unavailable in this browser.";
    setStatus("dispatch-status", sentence, isCritical);
    document.getElementById("dis-qty").value = "";
    updateDispatchHint();
  }

  function regionMode(mode) {
    showOnly("batch", mode);
    showOnly("audit", mode);
  }

  function restoreSample() {
    loadError = null;
    regionMode("loading");
    setFormsEnabled(false);
    window.setTimeout(function () {
      state = buildSeedState();
      ui.productId = "PRD-01";
      ui.batchNumber = fefoBatchNumber("PRD-01");
      persist();
      var panel = document.getElementById("restore-panel");
      if (panel) panel.hidden = true;
      render();
      syncUrl();
      setAlert("register-alert", "");
      setAlert("dispatch-alert", "");
      setStatus("register-status", "", false);
      setStatus("dispatch-status", "", false);
      setStatus("restore-status", "Sample ledger restored.", false);
    }, 220);
  }

  function onRegisterSubmit(event) {
    event.preventDefault();
    if (!state) return;
    clearRegisterErrors();
    setStatus("register-status", "", false);
    var form = event.currentTarget;
    var data = {
      productId: form.productId.value,
      facilityId: form.facilityId.value,
      batchNumber: form.batchNumber.value.trim(),
      quantity: readNumber(form.quantity.value),
      productionDate: form.productionDate.value,
      expirationDate: form.expirationDate.value,
      optimalTemperature: readNumber(form.optimalTemperature.value)
    };
    var errors = validateRegister(data);
    if (errors.length) {
      setAlert("register-alert", errors.map(function (e) { return e.message; }).join(" "));
      var first = applyFieldErrors(errors);
      if (first) first.focus();
      return;
    }
    registerBatch(data);
    form.batchNumber.value = "";
    form.quantity.value = "";
    form.productionDate.value = "";
    form.expirationDate.value = "";
    form.optimalTemperature.value = "";
    form.batchNumber.focus();
  }

  function onDispatchSubmit(event) {
    event.preventDefault();
    if (!state) return;
    clearDispatchErrors();
    setStatus("dispatch-status", "", false);
    var form = event.currentTarget;
    var selected = form.querySelector('input[name="batchNumber"]:checked');
    var data = {
      productId: ui.productId,
      batchNumber: selected ? selected.value : ui.batchNumber,
      quantity: readNumber(form.quantity.value)
    };
    var errors = validateDispatch(data);
    if (errors.length) {
      setAlert("dispatch-alert", errors[0].message);
      var first = applyFieldErrors(errors);
      if (first) first.focus();
      return;
    }
    ui.batchNumber = data.batchNumber;
    dispatchFromBatch(data);
  }

  function syncNav() {
    var hash = window.location.hash || "#board";
    document.querySelectorAll(".topnav a").forEach(function (link) {
      if (link.getAttribute("href") === hash) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  }

  function syncTableA11y() {
    var stacked = window.matchMedia("(max-width: 60rem)").matches;
    document.querySelectorAll(".data-table thead").forEach(function (thead) {
      if (stacked) thead.setAttribute("aria-hidden", "true");
      else thead.removeAttribute("aria-hidden");
    });
  }

  function syncNavHeight() {
    var bar = document.querySelector(".topbar");
    if (!bar) return;
    document.documentElement.style.setProperty("--nav-height", bar.offsetHeight + "px");
  }

  function bindFieldClearers() {
    var regIds = ["reg-product", "reg-facility", "reg-batch", "reg-qty", "reg-prod-date", "reg-exp-date", "reg-temp"];
    regIds.forEach(function (id) {
      var elInput = document.getElementById(id);
      if (!elInput) return;
      elInput.addEventListener("input", function () {
        if (elInput.getAttribute("aria-invalid") === "true") {
          markInvalid(elInput, false);
          updateRegisterHints();
        }
      });
    });

    var disQty = document.getElementById("dis-qty");
    if (disQty) {
      disQty.addEventListener("input", function () {
        if (disQty.getAttribute("aria-invalid") === "true") {
          markInvalid(disQty, false);
          setAlert("dispatch-alert", "");
          updateDispatchHint();
        }
      });
    }
  }

  function boot() {
    var loaded = loadLedger();
    state = loaded.state;
    loadError = loaded.error;
    if (state) readUrl();
    render();
    if (state) syncUrl();
    syncNav();
    syncNavHeight();

    document.getElementById("register-form").addEventListener("submit", onRegisterSubmit);
    document.getElementById("dispatch-form").addEventListener("submit", onDispatchSubmit);
    document.getElementById("reg-product").addEventListener("change", updateRegisterHints);
    document.getElementById("reg-facility").addEventListener("change", updateRegisterHints);
    document.getElementById("dis-product").addEventListener("change", function (event) {
      ui.productId = event.target.value;
      ui.batchNumber = fefoBatchNumber(ui.productId);
      clearDispatchErrors();
      setStatus("dispatch-status", "", false);
      renderDispatchLots();
      syncUrl();
    });
    document.getElementById("dispatch-lots").addEventListener("change", function (event) {
      if (event.target.name !== "batchNumber") return;
      ui.batchNumber = event.target.value;
      syncUrl();
      if (!document.getElementById("dis-qty").getAttribute("aria-invalid")) updateDispatchHint();
    });

    bindFieldClearers();

    var toggle = document.getElementById("nav-toggle");
    var nav = document.getElementById("topnav");
    toggle.addEventListener("click", function () {
      var open = nav.getAttribute("data-open") !== "true";
      nav.setAttribute("data-open", open ? "true" : "false");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      syncNavHeight();
    });
    nav.addEventListener("click", function (event) {
      if (event.target.tagName !== "A") return;
      if (window.matchMedia("(max-width: 60rem)").matches) {
        nav.setAttribute("data-open", "false");
        toggle.setAttribute("aria-expanded", "false");
        syncNavHeight();
      }
    });

    document.getElementById("restore-open").addEventListener("click", function () {
      document.getElementById("restore-panel").hidden = false;
      document.getElementById("restore-confirm").focus();
    });
    document.getElementById("restore-cancel").addEventListener("click", function () {
      document.getElementById("restore-panel").hidden = true;
      document.getElementById("restore-open").focus();
    });
    document.getElementById("restore-confirm").addEventListener("click", restoreSample);
    document.getElementById("batch-restore").addEventListener("click", restoreSample);

    window.addEventListener("hashchange", syncNav);
    window.addEventListener("resize", syncNavHeight);
    window.matchMedia("(max-width: 60rem)").addEventListener("change", syncTableA11y);
    if (window.ResizeObserver) {
      var observer = new ResizeObserver(syncNavHeight);
      observer.observe(document.querySelector(".topbar"));
    }
  }

  boot();
})();
