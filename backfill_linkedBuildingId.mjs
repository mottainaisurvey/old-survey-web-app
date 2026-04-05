/**
 * Bulk Migration: Backfill linkedBuildingId on existing customers
 *
 * Purpose:
 *   For customers that are linked to a building (have a non-null buildingId field),
 *   update their linkedBuildingId to use the arcgisBuildingId of the linked building
 *   when available, falling back to the existing buildingId code.
 *
 * Logic:
 *   1. Find all active customers where buildingId is set (linked customers)
 *   2. For each customer, look up the building by buildingId (legacy code)
 *   3. If building has arcgisBuildingId → set customer.linkedBuildingId = arcgisBuildingId
 *   4. If building has no arcgisBuildingId → set customer.linkedBuildingId = buildingId (no change)
 *   5. Use findByIdAndUpdate with runValidators: false to avoid legacy field validation errors
 *
 * Run with DRY_RUN=true to preview changes without applying them.
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, '.env') });

const DRY_RUN = process.env.DRY_RUN !== 'false'; // default: dry run

const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  console.error('ERROR: MONGODB_URI environment variable not set');
  process.exit(1);
}

// Minimal schemas — only the fields we need
// Use Mixed for companyId to handle both string and ObjectId values in legacy data
const BuildingSchema = new mongoose.Schema({
  buildingId: String,
  arcgisBuildingId: String,
  companyId: mongoose.Schema.Types.Mixed,
  isActive: Boolean,
}, { collection: 'buildings', strict: false });

const CustomerSchema = new mongoose.Schema({
  customerId: String,
  buildingId: String,
  linkedBuildingId: String,
  companyId: mongoose.Schema.Types.Mixed,
  isActive: Boolean,
}, { collection: 'customers', strict: false });

const Building = mongoose.model('Building', BuildingSchema);
const Customer = mongoose.model('Customer', CustomerSchema);

async function run() {
  console.log(`\n=== Backfill linkedBuildingId Migration ===`);
  console.log(`Mode: ${DRY_RUN ? 'DRY RUN (no changes will be made)' : 'LIVE (changes WILL be applied)'}`);
  console.log(`Connecting to MongoDB...`);

  await mongoose.connect(MONGODB_URI);
  console.log('Connected.\n');

  // Step 1: Find all active customers with a non-null buildingId
  const linkedCustomers = await Customer.find({
    isActive: true,
    buildingId: { $ne: null, $exists: true, $ne: '' },
  }).lean();

  console.log(`Found ${linkedCustomers.length} active customers with a buildingId set.\n`);

  let toUpdate = 0;
  let alreadyCorrect = 0;
  let buildingNotFound = 0;
  let noArcgisId = 0;
  const updates = [];
  const notFoundList = [];

  for (const customer of linkedCustomers) {
    const buildingCode = customer.buildingId;

    // Look up the building by its legacy buildingId code
    // Use $eq to avoid ObjectId casting issues with legacy string companyId values
    const building = await Building.findOne({
      buildingId: buildingCode,
      companyId: { $eq: customer.companyId },
      isActive: true,
    }).lean();

    if (!building) {
      buildingNotFound++;
      notFoundList.push({ customerId: customer.customerId || customer._id, buildingId: buildingCode });
      continue;
    }

    const preferredRef = building.arcgisBuildingId || building.buildingId;

    if (customer.linkedBuildingId === preferredRef) {
      alreadyCorrect++;
      continue;
    }

    if (!building.arcgisBuildingId) {
      noArcgisId++;
      // Still update linkedBuildingId to match buildingId if it's not set
      if (!customer.linkedBuildingId) {
        updates.push({
          customerId: customer._id,
          customerCode: customer.customerId,
          oldLinkedBuildingId: customer.linkedBuildingId,
          newLinkedBuildingId: building.buildingId,
          reason: 'set_missing_linkedBuildingId_from_buildingId',
        });
        toUpdate++;
      } else {
        alreadyCorrect++;
      }
      continue;
    }

    // Building has arcgisBuildingId — update customer
    updates.push({
      customerId: customer._id,
      customerCode: customer.customerId,
      oldLinkedBuildingId: customer.linkedBuildingId,
      newLinkedBuildingId: building.arcgisBuildingId,
      reason: 'upgrade_to_arcgisBuildingId',
    });
    toUpdate++;
  }

  console.log(`=== Summary ===`);
  console.log(`  Customers to update:        ${toUpdate}`);
  console.log(`  Already correct (no change): ${alreadyCorrect}`);
  console.log(`  Building not found:          ${buildingNotFound}`);
  console.log(`  Building has no arcgisId:    ${noArcgisId}`);

  if (notFoundList.length > 0) {
    console.log(`\n=== Customers with missing buildings (first 10) ===`);
    notFoundList.slice(0, 10).forEach(c => {
      console.log(`  customerId=${c.customerId}, buildingId=${c.buildingId}`);
    });
  }

  if (updates.length > 0) {
    console.log(`\n=== Sample updates (first 10) ===`);
    updates.slice(0, 10).forEach(u => {
      console.log(`  customer=${u.customerCode} | ${u.oldLinkedBuildingId} → ${u.newLinkedBuildingId} [${u.reason}]`);
    });
  }

  if (!DRY_RUN && updates.length > 0) {
    console.log(`\nApplying ${updates.length} updates...`);
    let applied = 0;
    let failed = 0;

    for (const u of updates) {
      try {
        await Customer.findByIdAndUpdate(
          u.customerId,
          { $set: { linkedBuildingId: u.newLinkedBuildingId } },
          { runValidators: false }
        );
        applied++;
      } catch (err) {
        failed++;
        console.error(`  FAILED for customer ${u.customerCode}: ${err.message}`);
      }
    }

    console.log(`\nDone. Applied: ${applied}, Failed: ${failed}`);
  } else if (DRY_RUN) {
    console.log(`\nDRY RUN complete. Re-run with DRY_RUN=false to apply changes.`);
  } else {
    console.log(`\nNo updates needed.`);
  }

  await mongoose.disconnect();
  console.log('Disconnected from MongoDB.');
}

run().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});
