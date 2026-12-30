# AgriStock AI — Agriculture and Food Stock System (Sprint #2 MVP)

**Assignment #4 — Sprint #2 Potentially Shippable Increment (`sprint-2` branch)**

AgriStock AI is a zero-dependency, browser-runnable FEFO (First-Expired, First-Out) inventory and spoilage-prevention dashboard with a testable UMD domain core.

## File Structure

- `index.html` — Semantic, accessible dashboard layout (Command Center, Active Batches, Register Batch, Outbound Dispatch, SensorStation Telemetry, StockMovement Audit Log)
- `src/core.js` — Dual-environment UMD module (`window.AgriStockCore` in browsers, `module.exports` in Node.js) containing all domain classes, validation, FEFO sorting, split-dispatch planning, `FreshnessAgent`, and Command Center actions
- `app.js` — DOM rendering (`createElement`/`textContent` only), event wiring, URL state sync, and `localStorage` persistence (`agristock.sprint2.v1` with automatic migration from `agristock.sprint1.v1`)
- `tokens.css`, `base.css`, `app.css` — Chivo Mono high-contrast design system
- `tests/agristock.test.js` — Deterministic unit tests using Node.js built-in `node:test` and `node:assert/strict`

## Running the App

Open `index.html` directly in any modern browser (`file://` or local static server). No build step, backend, or `npm install` is required.

## Running Automated Tests

```bash
node --test
```

## Domain Model (Aligned with Assignments #1–#3)

- `StorageFacility` (`facilityId`, `name`, `address`, `totalCapacity`, `facilityType`, `capacityUnit`)
- `FoodProduct` (`productId`, `name`, `category`, `unitType`, `criticalStockThreshold`, `dailyConsumptionRate`)
- `Batch` (`batchNumber`, `productId`, `facilityId`, `productionDate`, `expirationDate`, `quantity`, `optimalTemperature`)
- `StockMovement` (`movementId`, `timestamp`, `movementType`: `"in" | "out" | "wasted"`, `batchNumber`, `facilityId`, `quantity`)
- `SensorStation` (`stationId`, `facilityId`, `currentTemperature`, `currentHumidity`, `lastMeasurementTime`)
- `FreshnessAgent` (`agentId`, `modelVersion`, `operationalStatus`, `lastAnalysisTimestamp`, `analyzeBatches(state, referenceNow)`)
- `AgentAction` (`actionId`, `agentId`, `batchNumber`, `actionType`, `urgencyLevel`, `approvalStatus`, `riskScore`, `recommendation`, `reasoning`, `createdAt`, `snapshot`)
