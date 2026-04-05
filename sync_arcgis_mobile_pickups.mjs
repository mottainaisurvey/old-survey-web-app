#!/usr/bin/env node
/**
 * Sync Mobile App Pickups to ArcGIS Feature Layer
 * This script queries MongoDB for NEW mobile app pickups with GPS coordinates
 * and ADDS them to the ArcGIS layer (does not delete existing records)
 * 
 * Run via cron every 15 minutes to keep the layer updated
 */
import { MongoClient } from 'mongodb';
import https from 'https';
import fs from 'fs';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/arcgis';

// ArcGIS Configuration
const ARCGIS_USERNAME = 'mottainai';
const ARCGIS_PASSWORD = 'MottainaI(2025)_Recycling@?';
const FEATURE_SERVICE_URL = `https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Mobile_App_Pickup_Layer/FeatureServer/0`;

// Track synced building IDs to avoid duplicates
const SYNCED_FILE = '/var/www/upwork.kowope.xyz/synced_building_ids.json';

let arcgisToken = null;

// Helper: Make HTTPS POST request with form data
function makePostRequest(url, formData) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const postData = formData.toString();
    
    const reqOptions = {
      hostname: urlObj.hostname,
      path: urlObj.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postData)
      }
    };
    
    const req = https.request(reqOptions, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve(parsed);
        } catch (e) {
          resolve(data);
        }
      });
    });
    
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

// Get ArcGIS token
async function getArcGISToken() {
  const tokenUrl = 'https://www.arcgis.com/sharing/rest/generateToken';
  const params = new URLSearchParams({
    username: ARCGIS_USERNAME,
    password: ARCGIS_PASSWORD,
    referer: 'https://www.arcgis.com',
    f: 'json'
  });
  
  const response = await makePostRequest(tokenUrl, params);
  
  if (response.token) {
    return response.token;
  } else {
    throw new Error(`Failed to get ArcGIS token: ${JSON.stringify(response)}`);
  }
}

// Query existing building IDs from ArcGIS
async function getExistingBuildingIds(token) {
  const queryUrl = `${FEATURE_SERVICE_URL}/query`;
  const params = new URLSearchParams({
    where: '1=1',
    outFields: 'building_id',
    returnGeometry: 'false',
    f: 'json',
    token: token
  });
  
  const response = await makePostRequest(queryUrl, params);
  
  const buildingIds = new Set();
  if (response.features) {
    response.features.forEach(f => {
      if (f.attributes?.building_id) {
        buildingIds.add(f.attributes.building_id);
      }
    });
  }
  
  return buildingIds;
}

// Add features to the layer
async function addFeatures(token, features) {
  const addUrl = `${FEATURE_SERVICE_URL}/addFeatures`;
  const params = new URLSearchParams({
    features: JSON.stringify(features),
    f: 'json',
    token: token
  });
  
  const response = await makePostRequest(addUrl, params);
  
  const successCount = response.addResults?.filter(r => r.success).length || 0;
  const failCount = response.addResults?.filter(r => !r.success).length || 0;
  
  return { successCount, failCount, response };
}

// Calculate amount from form data
function calculateAmount(record) {
  const amounts = [
    record.amount_r1, record.amount_r2, record.amount_r3,
    record.amount_c1, record.amount_c2, record.amount_c3,
    record.amount_c4, record.amount_c5, record.amount_c6
  ].filter(a => a && a > 0);
  
  if (amounts.length > 0) return amounts[0];
  
  const qty = record.bin_qty_per_pickup || 1;
  if (record.high_residential_price) return record.high_residential_price * qty;
  if (record.medium_residential_price) return record.medium_residential_price * qty;
  if (record.low_residential_price) return record.low_residential_price * qty;
  
  return 3000 * qty;
}

// Convert MongoDB records to ArcGIS features
function convertMongoToArcGIS(records) {
  return records.map((record) => ({
    attributes: {
      building_id: record.buildingId || '',
      customer_name: null,
      customer_type: record.customer_type || '',
      bin_type: record.bin_type || '',
      bin_quantity: parseInt(record.bin_qty_per_pickup) || 1,
      amount: calculateAmount(record),
      pickup_date: record.pick_up_date ? new Date(record.pick_up_date).getTime() : null,
      created_at: record.createdAt ? new Date(record.createdAt).getTime() : null,
      source: 'mobile_app',
      company_name: null,
      zoho_status: record.zohoInvoiceId ? 'invoiced' : 'pending',
      gps_source: 'mobile_gps'
    },
    geometry: {
      x: parseFloat(record.longitude),
      y: parseFloat(record.latitude),
      spatialReference: { wkid: 4326 }
    }
  }));
}

// Main sync function
async function syncMobilePickups() {
  const client = new MongoClient(MONGODB_URI);
  
  try {
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] Starting sync...`);
    
    // Connect to MongoDB
    await client.connect();
    
    const db = client.db('arcgis');
    const collection = db.collection('formsubmissions');
    
    // Query for records with valid GPS coordinates
    const records = await collection.find({
      latitude: { $gt: 0 },
      longitude: { $gt: 0 }
    }).sort({ createdAt: -1 }).toArray();
    
    if (records.length === 0) {
      console.log(`[${timestamp}] No GPS records found`);
      return;
    }
    
    // Get ArcGIS token
    arcgisToken = await getArcGISToken();
    
    // Get existing building IDs from ArcGIS
    const existingIds = await getExistingBuildingIds(arcgisToken);
    console.log(`[${timestamp}] Existing features in ArcGIS: ${existingIds.size}`);
    
    // Filter to only new records
    const newRecords = records.filter(r => !existingIds.has(r.buildingId));
    
    if (newRecords.length === 0) {
      console.log(`[${timestamp}] No new records to sync`);
      return;
    }
    
    console.log(`[${timestamp}] Found ${newRecords.length} new records to add`);
    
    // Convert and add new features
    const features = convertMongoToArcGIS(newRecords);
    const result = await addFeatures(arcgisToken, features);
    
    console.log(`[${timestamp}] Added ${result.successCount} features (${result.failCount} failed)`);
    
  } catch (error) {
    console.error(`[${new Date().toISOString()}] Sync Error: ${error.message}`);
  } finally {
    await client.close();
  }
}

// Run sync
syncMobilePickups();
