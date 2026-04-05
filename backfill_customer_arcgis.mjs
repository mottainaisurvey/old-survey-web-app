#!/usr/bin/env node
/**
 * Backfill arcgisBuildingId on existing linked customers.
 * For each customer that has a buildingId or linkedBuildingId but no arcgisBuildingId,
 * look up the Building document and copy its arcgisBuildingId.
 *
 * Also backfills arcgisBuildingId on formSubmissions where buildingId is a legacy code.
 *
 * Run: node backfill_customer_arcgis.mjs [--live]
 */
import mongoose from "mongoose";
import { readFileSync } from "fs";

const DRY_RUN = !process.argv.includes("--live");
console.log(`Mode: ${DRY_RUN ? "DRY RUN (pass --live to apply)" : "LIVE"}`);

// ─── Load env ────────────────────────────────────────────────────────────────
const envPath = "/var/www/upwork.kowope.xyz/.env";
const envVars = {};
try {
  readFileSync(envPath, "utf-8").split("\n").forEach(line => {
    const [k, ...v] = line.split("=");
    if (k && v.length) envVars[k.trim()] = v.join("=").trim().replace(/^["']|["']$/g, "");
  });
} catch (e) {
  console.error("Could not read .env:", e.message);
  process.exit(1);
}

const MONGO_URI = envVars.MONGODB_URI || envVars.MONGO_URI || envVars.DATABASE_URL;
if (!MONGO_URI) { console.error("No MONGODB_URI found."); process.exit(1); }

await mongoose.connect(MONGO_URI);
console.log("Connected to MongoDB.\n");

const db = mongoose.connection.db;

// ─── Backfill Customers ───────────────────────────────────────────────────────
console.log("=== CUSTOMER BACKFILL ===");
const customers = await db.collection("customers").find({
  $or: [
    { buildingId: { $exists: true, $ne: null } },
    { linkedBuildingId: { $exists: true, $ne: null } }
  ],
  arcgisBuildingId: { $in: [null, undefined, ""] }
}).toArray();

console.log(`Found ${customers.length} customers without arcgisBuildingId.`);

let custUpdated = 0, custSkipped = 0, custNotFound = 0;

for (const customer of customers) {
  const lookupId = customer.linkedBuildingId || customer.buildingId;
  if (!lookupId) { custSkipped++; continue; }

  // Look up the Building
  const building = await db.collection("buildings").findOne({
    $or: [
      { buildingId: lookupId },
      { arcgisBuildingId: lookupId }
    ]
  }, { projection: { arcgisBuildingId: 1, buildingId: 1 } });

  if (!building) {
    console.log(`  NOT FOUND: Customer ${customer.customerId || customer._id} → buildingId="${lookupId}"`);
    custNotFound++;
    continue;
  }

  const newArcgisId = building.arcgisBuildingId || null;
  console.log(`  ${DRY_RUN ? "[DRY]" : "[UPDATE]"} Customer ${customer.customerId || customer._id}: arcgisBuildingId = "${newArcgisId}"`);

  if (!DRY_RUN) {
    await db.collection("customers").updateOne(
      { _id: customer._id },
      { $set: { arcgisBuildingId: newArcgisId } }
    );
  }
  custUpdated++;
}

console.log(`\nCustomers: ${custUpdated} to update, ${custNotFound} buildings not found, ${custSkipped} skipped.\n`);

// ─── Backfill FormSubmissions ─────────────────────────────────────────────────
console.log("=== FORM SUBMISSION BACKFILL ===");
const submissions = await db.collection("formsubmissions").find({
  buildingId: { $exists: true, $ne: null },
  arcgisBuildingId: { $in: [null, undefined, ""] }
}).toArray();

console.log(`Found ${submissions.length} formSubmissions without arcgisBuildingId.`);

let subUpdated = 0, subArcgisPattern = 0, subNotFound = 0;

for (const sub of submissions) {
  const bid = sub.buildingId;
  if (!bid) continue;

  let arcgisId = null;

  // If buildingId looks like an arcgisBuildingId (contains space or LASIKA pattern)
  if (bid.includes(" ") || /LASIKA\d+/i.test(bid)) {
    arcgisId = bid;
    subArcgisPattern++;
  } else {
    // Look up the Building
    const building = await db.collection("buildings").findOne({
      $or: [{ buildingId: bid }, { arcgisBuildingId: bid }]
    }, { projection: { arcgisBuildingId: 1 } });

    if (building && building.arcgisBuildingId) {
      arcgisId = building.arcgisBuildingId;
    } else {
      subNotFound++;
      continue;
    }
  }

  if (!DRY_RUN) {
    await db.collection("formsubmissions").updateOne(
      { _id: sub._id },
      { $set: { arcgisBuildingId: arcgisId } }
    );
  }
  subUpdated++;
}

console.log(`FormSubmissions: ${subUpdated} to update (${subArcgisPattern} via pattern match, ${subUpdated - subArcgisPattern} via building lookup), ${subNotFound} buildings not found.`);

await mongoose.disconnect();
console.log("\nDone.");
