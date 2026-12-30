(function () {
  "use strict";

  var Core = window.AgriStockCore;
  if (!Core) {
    throw new Error("AgriStockCore must be loaded before app.js.");
  }

  var STORAGE_KEY = Core.STORAGE_KEY;
  var LEGACY_STORAGE_KEY = Core.LEGACY_STORAGE_KEY;

  var state = null;
  var loadError = null;
  var autoScanTimer = null;
  var ui = { productId: "PRD-01", batchNumber: "B-TOM-1017" };

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function loadLedger() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        var normalized = Core.normalizeLedgerShape(parsed);
        if (!normalized) return { state: null, error: "The saved ledger has an unexpected shape." };
        return { state: normalized, error: null };
      }

      var legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        var legacyParsed = JSON.parse(legacyRaw);
        var migrated = Core.migrateSprint1ToSprint2(legacyParsed);
        if (migrated) {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
          } catch (e) {
            // Ignore write errors in restricted contexts.
          }
          return { state: migrated, error: null };
        }
      }

      return { state: Core.buildSeedState(), error: null };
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

  function formatDate(iso) {
    var parts = iso.split("-");
    var month = MONTHS[Number(parts[1]) - 1] || parts[1];
    return Number(parts[2]) + " " + month + " " + parts[0];
  }

  function formatTimestamp(iso) {
    if (!iso) return "pending";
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

  function daysLabel(days) {
    if (days < 0) return "Expired (" + Math.abs(days) + "\u00a0d ago)";
    if (days === 0) return "Today";
    if (days === 1) return "1\u00a0day";
    return days + "\u00a0days";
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
    var scanBtn = document.getElementById("agent-scan-btn");
    if (scanBtn) scanBtn.disabled = !enabled;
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
      if (Core.productById(state, previous)) select.value = previous;
    });

    if (disProduct && Core.productById(state, ui.productId)) {
      disProduct.value = ui.productId;
    }

    if (regFacility) {
      var prevFac = regFacility.value;
      regFacility.replaceChildren();
      state.StorageFacility.forEach(function (facility) {
        var opt = document.createElement("option");
        opt.value = facility.facilityId;
        opt.textContent = facility.facilityId + " \u00b7 " + facility.name + " (" + Core.getFacilityUnit(facility) + ")";
        regFacility.append(opt);
      });
      if (Core.facilityById(state, prevFac)) regFacility.value = prevFac;
    }
  }

  function renderCommandCenter() {
    var pendingList = document.getElementById("cc-pending-list");
    var emptyEl = document.getElementById("cc-empty");
    var historyWrap = document.getElementById("cc-history-wrap");
    var historyList = document.getElementById("cc-history-list");
    var statusBadge = document.getElementById("agent-status-badge");
    var lastScan = document.getElementById("agent-last-scan");
    if (!pendingList || !emptyEl) return;

    pendingList.replaceChildren();
    if (historyList) historyList.replaceChildren();

    if (!state) {
      emptyEl.hidden = false;
      if (historyWrap) historyWrap.hidden = true;
      return;
    }

    var agent = state.FreshnessAgent;
    if (statusBadge && agent) {
      statusBadge.textContent = agent.agentId + " \u00b7 " + agent.modelVersion + " \u00b7 " + agent.operationalStatus;
    }
    if (lastScan && agent) {
      lastScan.textContent = "Last scan: " + formatTimestamp(agent.lastAnalysisTimestamp);
    }

    var actions = Array.isArray(state.AgentAction) ? state.AgentAction : [];
    var pending = actions
      .filter(function (a) { return a.approvalStatus === "pending"; })
      .slice()
      .sort(function (a, b) { return b.riskScore - a.riskScore; });

    if (!pending.length) {
      emptyEl.hidden = false;
    } else {
      emptyEl.hidden = true;
      pending.forEach(function (action) {
        var batch = Core.byId(state.Batch, "batchNumber", action.batchNumber);
        var product = batch ? Core.productById(state, batch.productId) : null;
        var facility = batch ? Core.facilityById(state, batch.facilityId) : null;

        var card = el("article", "cc-card urgency-" + action.urgencyLevel);
        var top = el("div", "cc-card-top");
        top.append(
          el("span", "cc-urgency cc-urgency-" + action.urgencyLevel, action.urgencyLevel.toUpperCase()),
          el("span", "cc-risk", "Risk " + action.riskScore + "/100 \u00b7 " + action.actionId)
        );

        var title = el("p", "cc-card-title", action.actionType);
        var metaText = action.batchNumber +
          (product ? " \u00b7 " + product.name : "") +
          (batch && product ? " (" + Core.withUnit(batch.quantity, product.unitType) + ")" : "") +
          (facility ? " \u00b7 " + facility.name : "");
        var meta = el("p", "cc-card-meta", metaText);

        var rec = el("p", "cc-rec", action.recommendation);

        var details = document.createElement("details");
        details.className = "cc-reasoning";
        var summary = el("summary", "", "Agent reasoning");
        var reasonText = el("p", "", action.reasoning);
        details.append(summary, reasonText);

        var btnRow = el("div", "cc-actions");
        var approveBtn = el("button", "btn btn-primary", "Approve");
        approveBtn.type = "button";
        approveBtn.dataset.actionId = action.actionId;
        approveBtn.dataset.decision = "approve";

        var rejectBtn = el("button", "btn btn-ghost", "Reject");
        rejectBtn.type = "button";
        rejectBtn.dataset.actionId = action.actionId;
        rejectBtn.dataset.decision = "reject";

        btnRow.append(approveBtn, rejectBtn);
        card.append(top, title, meta, rec, details, btnRow);
        pendingList.append(card);
      });
    }

    var history = actions.filter(function (a) { return a.approvalStatus !== "pending"; });
    if (historyWrap && historyList) {
      if (!history.length) {
        historyWrap.hidden = true;
      } else {
        historyWrap.hidden = false;
        history.forEach(function (action) {
          var row = el("div", "cc-history-row");
          var info = el("div", "cc-history-info");
          info.append(
            el("span", "cc-status-pill cc-status-" + action.approvalStatus, action.approvalStatus),
            el("strong", "", action.batchNumber),
            el("span", "", action.actionType + " (" + action.actionId + ")")
          );
          row.append(info);
          if (action.approvalStatus === "approved" || action.approvalStatus === "rejected") {
            var undoBtn = el("button", "btn btn-ghost", "Undo");
            undoBtn.type = "button";
            undoBtn.dataset.actionId = action.actionId;
            undoBtn.dataset.decision = "undo";
            row.append(undoBtn);
          }
          historyList.append(row);
        });
      }
    }
  }

  function renderSensors() {
    var grid = document.getElementById("sensor-grid");
    if (!grid || !state) return;
    grid.replaceChildren();
    var stations = Array.isArray(state.SensorStation) ? state.SensorStation : [];
    stations.forEach(function (station) {
      var facility = Core.facilityById(state, station.facilityId);
      var card = el("article", "sensor-card");

      var head = el("div", "sensor-head");
      head.append(
        el("span", "sensor-id", station.stationId),
        el("span", "sensor-facility", facility ? facility.name : station.facilityId)
      );

      var readings = el("div", "sensor-readings");
      var tempMetric = el("div", "sensor-metric", station.currentTemperature + " °C");
      tempMetric.append(el("span", "sensor-metric-label", "Temperature"));
      var humMetric = el("div", "sensor-metric", station.currentHumidity + " %");
      humMetric.append(el("span", "sensor-metric-label", "Humidity"));
      readings.append(tempMetric, humMetric);

      var timeEl = el("p", "sensor-time", "Measured: " + formatTimestamp(station.lastMeasurementTime));

      var form = document.createElement("form");
      form.className = "sensor-form";
      form.dataset.stationId = station.stationId;

      var tempField = el("div", "field");
      var tempLabel = document.createElement("label");
      tempLabel.setAttribute("for", "sns-temp-" + station.stationId);
      tempLabel.textContent = "Temp (°C)";
      var tempInput = document.createElement("input");
      tempInput.className = "input";
      tempInput.id = "sns-temp-" + station.stationId;
      tempInput.name = "temperature";
      tempInput.type = "number";
      tempInput.step = "0.1";
      tempInput.value = String(station.currentTemperature);
      tempField.append(tempLabel, tempInput);

      var humField = el("div", "field");
      var humLabel = document.createElement("label");
      humLabel.setAttribute("for", "sns-hum-" + station.stationId);
      humLabel.textContent = "Humidity (%)";
      var humInput = document.createElement("input");
      humInput.className = "input";
      humInput.id = "sns-hum-" + station.stationId;
      humInput.name = "humidity";
      humInput.type = "number";
      humInput.step = "1";
      humInput.min = "0";
      humInput.max = "100";
      humInput.value = String(station.currentHumidity);
      humField.append(humLabel, humInput);

      var submitBtn = el("button", "btn btn-ghost", "Update & Scan");
      submitBtn.type = "submit";

      form.append(tempField, humField, submitBtn);
      card.append(head, readings, timeEl, form);
      grid.append(card);
    });
  }

  function renderPlates() {
    var container = document.getElementById("facility-plates");
    if (!container || !state) return;
    container.replaceChildren();
    state.StorageFacility.forEach(function (facility) {
      var free = Core.freeCapacity(state, facility.facilityId);
      var used = Core.occupiedCapacity(state, facility.facilityId);
      var unit = Core.getFacilityUnit(facility);
      var pct = facility.totalCapacity > 0
        ? Math.min(100, Math.max(0, Math.round((used / facility.totalCapacity) * 100)))
        : 0;

      var plate = el("div", "plate");
      var nameLine = el("p", "plate-name");
      nameLine.append(el("span", "plate-id", facility.facilityId), document.createTextNode(" " + facility.name));

      var figLine = el("p", "plate-figure");
      var fig = el("span", "figure", Core.formatNumber(free));
      fig.id = "free-" + facility.facilityId;
      var unitText = el(
        "span",
        "plate-unit",
        unit + " free of " + Core.formatNumber(facility.totalCapacity) + " (" + Core.formatNumber(used) + " used)"
      );
      figLine.append(fig, unitText);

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
      var total = Core.productTotal(state, product.productId);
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
        Core.withUnit(total, product.unitType) + " total \u00b7 threshold " + Core.withUnit(product.criticalStockThreshold, product.unitType)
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
    var products = Core.criticalProducts(state);
    if (!products.length) {
      banner.hidden = true;
      syncNavHeight();
      return;
    }
    products.forEach(function (product) {
      var remaining = Core.productTotal(state, product.productId);
      var line = el("p", "critical-line");
      var badgeNode = el("span", "critical-badge", "Critical Stock Alert");
      var text = document.createTextNode(
        product.name + " (" + product.productId + ") fell below threshold: " +
        Core.withUnit(remaining, product.unitType) + " remaining vs " +
        Core.withUnit(product.criticalStockThreshold, product.unitType) + " threshold."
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
    var rows = Core.activeBatches(state);
    if (!rows.length) {
      showOnly("batch", "empty");
      return;
    }
    var body = document.getElementById("batch-tbody");
    var priority = Core.fefoPrioritySet(state);
    body.replaceChildren();
    rows.forEach(function (batch) {
      var product = Core.productById(state, batch.productId);
      var facility = Core.facilityById(state, batch.facilityId);
      var days = Core.shelfLifeDays(batch.expirationDate);
      var tr = document.createElement("tr");
      tr.dataset.batch = batch.batchNumber;
      tr.dataset.product = batch.productId;
      if (days < 0) {
        tr.className = "is-expired";
      } else if (days <= 5) {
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

      var statusWrap = document.createElement("span");
      if (days < 0) {
        statusWrap.append(el("span", "badge", "Expired — Dispose"));
      } else if (priority[batch.batchNumber]) {
        statusWrap.append(badge());
      }
      if (typeof batch.discountPercent === "number") {
        statusWrap.append(el("span", "badge-discount", "-" + batch.discountPercent + "% Sale"));
      }
      if (batch.routingStatus) {
        statusWrap.append(el("span", "badge-discount", batch.routingStatus));
      }

      tr.append(
        cell("Batch Number", batch.batchNumber),
        cell("Product", product ? product.name : batch.productId),
        cell("Facility", facility ? facility.name : batch.facilityId),
        cell("Produced", prodTime),
        cell("Expires", expTime),
        cell("Shelf Life", daysLabel(days), "num", "days"),
        cell("Quantity", product ? Core.withUnit(batch.quantity, product.unitType) : Core.formatNumber(batch.quantity), "num"),
        cell("Opt. Temp", batch.optimalTemperature + "\u00a0°C", "num"),
        cell("FEFO Status", statusWrap)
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
    var rows = Core.auditMovements(state);
    if (!rows.length) {
      showOnly("audit", "empty");
      return;
    }
    var body = document.getElementById("audit-tbody");
    body.replaceChildren();
    rows.forEach(function (movement) {
      var batch = Core.byId(state.Batch, "batchNumber", movement.batchNumber);
      var product = batch ? Core.productById(state, batch.productId) : null;
      var facility = Core.facilityById(state, movement.facilityId);
      var tr = document.createElement("tr");
      var time = document.createElement("time");
      time.dateTime = movement.timestamp;
      time.textContent = formatTimestamp(movement.timestamp);

      var typeClass = "move-out";
      if (movement.movementType === "in") typeClass = "move-in";
      else if (movement.movementType === "wasted") typeClass = "move-wasted";

      var typeBadge = el("span", "move-type " + typeClass, movement.movementType);

      tr.append(
        cell("Movement ID", movement.movementId),
        cell("Timestamp", time),
        cell("Type", typeBadge),
        cell("Product", product ? product.name : "—"),
        cell("Batch Number", movement.batchNumber),
        cell("Facility", facility ? facility.name : movement.facilityId),
        cell("Quantity", product ? Core.withUnit(movement.quantity, product.unitType) : Core.formatNumber(movement.quantity), "num")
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
    var product = Core.productById(state, ui.productId);
    var rows = Core.getFefoBatchesForProduct(state, ui.productId);
    if (!rows.length) {
      ui.batchNumber = null;
      host.append(el("p", "hint", product
        ? "No non-expired active batch of " + product.name + ". Register a batch before dispatch."
        : "Choose a FoodProduct."));
      updateDispatchHint();
      return;
    }
    if (!rows.some(function (batch) { return batch.batchNumber === ui.batchNumber; })) {
      ui.batchNumber = rows[0].batchNumber;
    }
    rows.forEach(function (batch, index) {
      var facility = Core.facilityById(state, batch.facilityId);
      var days = Core.shelfLifeDays(batch.expirationDate);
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
      copy.append(el("span", "lot-meta", (product ? Core.withUnit(batch.quantity, product.unitType) : Core.formatNumber(batch.quantity)) +
        " at " + (facility ? facility.name : batch.facilityId)));
      if (index === 0) copy.append(badge());
      label.append(input, copy);
      host.append(label);
    });
    updateDispatchHint();
  }

  function updateDispatchHint() {
    var product = state ? Core.productById(state, ui.productId) : null;
    var select = document.getElementById("dis-product");
    if (select && product && select.value !== ui.productId) select.value = ui.productId;
    if (!state || !product) {
      hint("dis-product-hint", "Active non-expired batches of this FoodProduct, earliest expiration first.", false);
      hint("dis-qty-hint", "Enter the quantity to dispatch from the selected batch.", false);
      return;
    }
    hint("dis-product-hint", product.category + ", sorted earliest expiration first.", false);
    var batch = ui.batchNumber ? Core.byId(state.Batch, "batchNumber", ui.batchNumber) : null;
    if (!batch || batch.quantity <= 0 || batch.productId !== ui.productId || Core.shelfLifeDays(batch.expirationDate) < 0) {
      hint("dis-qty-hint", "No active non-expired batch available to dispatch.", false);
      return;
    }
    hint("dis-qty-hint", "Up to " + Core.withUnit(batch.quantity, product.unitType) + " available in " + batch.batchNumber + ".", false);
  }

  function updateRegisterHints() {
    var productSelect = document.getElementById("reg-product");
    var facilitySelect = document.getElementById("reg-facility");
    var product = productSelect && state ? Core.productById(state, productSelect.value) : null;
    var facility = facilitySelect && state ? Core.facilityById(state, facilitySelect.value) : null;
    if (product) {
      hint("reg-product-hint", product.category + ", unitType " + product.unitType + ".", false);
      hint("reg-qty-hint", "Greater than 0, in " + product.unitType + ".", false);
    }
    if (facility && state) {
      hint(
        "reg-facility-hint",
        facility.facilityType + " (" + Core.getFacilityUnit(facility) + "). " +
          Core.formatNumber(Core.freeCapacity(state, facility.facilityId)) + " free of " +
          Core.formatNumber(facility.totalCapacity) + ".",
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
    renderCommandCenter();
    renderPlates();
    renderProductStrip();
    renderCritical();
    renderBatches();
    renderSensors();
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
      if (product && Core.productById(state, product)) ui.productId = product;
      var batch = params.get("batch");
      var fefo = state ? Core.fefoBatchNumber(state, ui.productId) : "B-TOM-1017";
      if (batch && state && state.Batch.some(function (item) {
        return item.batchNumber === batch && item.productId === ui.productId && item.quantity > 0 && Core.shelfLifeDays(item.expirationDate) >= 0;
      })) {
        ui.batchNumber = batch;
      } else {
        ui.batchNumber = fefo;
      }
    } catch (err) {
      ui.batchNumber = state ? Core.fefoBatchNumber(state, ui.productId) : null;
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

  function regionMode(mode) {
    showOnly("batch", mode);
    showOnly("audit", mode);
  }

  function restoreSample() {
    loadError = null;
    regionMode("loading");
    setFormsEnabled(false);
    window.setTimeout(function () {
      state = Core.buildSeedState();
      ui.productId = "PRD-01";
      ui.batchNumber = Core.fefoBatchNumber(state, "PRD-01");
      persist();
      var panel = document.getElementById("restore-panel");
      if (panel) panel.hidden = true;
      render();
      syncUrl();
      setAlert("register-alert", "");
      setAlert("dispatch-alert", "");
      setStatus("register-status", "", false);
      setStatus("dispatch-status", "", false);
      setStatus("cc-status", "", false);
      setStatus("sensor-status", "", false);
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
    var result = Core.registerBatch(state, data);
    if (!result.ok) {
      setAlert("register-alert", result.errors.map(function (e) { return e.message; }).join(" "));
      var first = applyFieldErrors(result.errors);
      if (first) first.focus();
      return;
    }
    Core.analyzeBatches(state);
    var kept = persist();
    if (result.batch.productId === ui.productId) {
      ui.batchNumber = Core.fefoBatchNumber(state, ui.productId);
    }
    render();
    syncUrl();
    var sentence = "Batch " + result.batch.batchNumber + " registered. Inbound StockMovement " + result.movement.movementId + " (\"in\") recorded.";
    setStatus("register-status", kept ? sentence : sentence + " Storage unavailable in this browser.", false);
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
    var result = Core.dispatchFromBatch(state, data);
    if (!result.ok) {
      setAlert("dispatch-alert", result.errors[0].message);
      var first = applyFieldErrors(result.errors);
      if (first) first.focus();
      return;
    }
    ui.batchNumber = Core.fefoBatchNumber(state, ui.productId);
    var kept = persist();
    render();
    syncUrl();

    var product = Core.productById(state, result.batch.productId);
    var left = product ? Core.withUnit(result.batch.quantity, product.unitType) : Core.formatNumber(result.batch.quantity);
    var sentence = Core.withUnit(result.movement.quantity, product ? product.unitType : "") +
      " dispatched from " + result.batch.batchNumber +
      ". Outbound StockMovement " + result.movement.movementId + " (\"out\") logged. " + left + " remains in batch.";
    if (result.isCritical && product) {
      sentence += " CRITICAL STOCK ALERT: " + product.name + " total stock is now " +
        Core.withUnit(result.totalRemaining, product.unitType) + " (below " +
        Core.withUnit(product.criticalStockThreshold, product.unitType) + " threshold).";
    }
    if (!kept) sentence += " Storage unavailable in this browser.";
    setStatus("dispatch-status", sentence, result.isCritical);
    document.getElementById("dis-qty").value = "";
    updateDispatchHint();
  }

  function runAgentScan(sourceLabel) {
    if (!state) return;
    var added = Core.analyzeBatches(state);
    persist();
    render();
    var msg = (sourceLabel || "Manual scan") + " complete: " +
      (added.length ? added.length + " new risk action(s) flagged." : "no new risk actions.");
    setStatus("cc-status", msg, added.length > 0);
  }

  function onCommandCenterClick(event) {
    var btn = event.target.closest("button[data-action-id]");
    if (!btn || !state) return;
    var actionId = btn.dataset.actionId;
    var decision = btn.dataset.decision;

    if (decision === "approve") {
      var resA = Core.approveAgentAction(state, actionId);
      if (resA.ok) {
        persist();
        render();
        setStatus("cc-status", "Approved " + actionId + " (" + resA.action.actionType + " for " + resA.action.batchNumber + ").", false);
      }
    } else if (decision === "reject") {
      var resR = Core.rejectAgentAction(state, actionId);
      if (resR.ok) {
        persist();
        render();
        setStatus("cc-status", "Rejected " + actionId + " without modifying stock.", false);
      }
    } else if (decision === "undo") {
      var resU = Core.undoAgentAction(state, actionId);
      if (resU.ok) {
        persist();
        render();
        setStatus("cc-status", "Reverted " + actionId + ". Stock & movement ledger restored to prior state.", false);
      }
    }
  }

  function onSensorSubmit(event) {
    if (!event.target.classList.contains("sensor-form") || !state) return;
    event.preventDefault();
    var form = event.target;
    var stationId = form.dataset.stationId;
    var temp = readNumber(form.temperature.value);
    var hum = readNumber(form.humidity.value);
    if (temp == null || hum == null) {
      setStatus("sensor-status", "Enter valid numeric temperature and humidity values.", true);
      return;
    }
    Core.updateSensorStation(state, stationId, { currentTemperature: temp, currentHumidity: hum });
    var added = Core.analyzeBatches(state);
    persist();
    render();
    setStatus(
      "sensor-status",
      "Updated " + stationId + " (" + temp + " °C, " + hum + "%). Agent scan complete: " + added.length + " new action(s).",
      added.length > 0
    );
  }

  function toggleAutoScan(enabled) {
    if (autoScanTimer) {
      window.clearInterval(autoScanTimer);
      autoScanTimer = null;
    }
    if (enabled) {
      autoScanTimer = window.setInterval(function () {
        runAgentScan("Background Auto-Scan");
      }, 60000);
      setStatus("cc-status", "Background Auto-Scan enabled (60s interval).", false);
    } else {
      setStatus("cc-status", "Background Auto-Scan paused.", false);
    }
  }

  function syncNav() {
    var hash = window.location.hash || "#command-center";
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
      ui.batchNumber = Core.fefoBatchNumber(state, ui.productId);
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

    document.getElementById("command-center").addEventListener("click", onCommandCenterClick);
    document.getElementById("agent-scan-btn").addEventListener("click", function () {
      runAgentScan("Manual scan");
    });
    document.getElementById("agent-autoscan").addEventListener("change", function (event) {
      toggleAutoScan(event.target.checked);
    });
    document.getElementById("sensor-grid").addEventListener("submit", onSensorSubmit);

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
