#!/usr/bin/env node
/**
 * Restore ALL 603 original records AND add ALL new mobile GPS pickups to ArcGIS
 * No deduplication - keeps complete history
 */
import { MongoClient } from 'mongodb';
import https from 'https';
import fs from 'fs';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/arcgis';

// ArcGIS Configuration
const ARCGIS_USERNAME = 'mottainai';
const ARCGIS_PASSWORD = 'MottainaI(2025)_Recycling@?';
const FEATURE_SERVICE_URL = `https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Mobile_App_Pickup_Layer/FeatureServer/0`;

// Path to original GeoJSON
const GEOJSON_PATH = '/var/www/upwork.kowope.xyz/Mobile_App_Pickup_Layer.geojson';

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
    console.log('✅ ArcGIS token obtained');
    return response.token;
  } else {
    throw new Error(`Failed to get ArcGIS token: ${JSON.stringify(response)}`);
  }
}

// Delete all existing features from the layer
async function deleteAllFeatures(token) {
  const deleteUrl = `${FEATURE_SERVICE_URL}/deleteFeatures`;
  const params = new URLSearchParams({
    where: '1=1',
    f: 'json',
    token: token
  });
  
  const response = await makePostRequest(deleteUrl, params);
  console.log(`🗑️  Deleted existing features: ${response.deleteResults?.length || 0}`);
  return response;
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
  console.log(`✅ Added ${successCount} features (${failCount} failed)`);
  
  return { successCount, failCount, response };
}

// Convert GeoJSON features to ArcGIS format
function convertGeoJSONToArcGIS(geojsonFeatures) {
  return geojsonFeatures.map((feature) => {
    const props = feature.properties || {};
    return {
      attributes: {
        building_id: props.building_id || '',
        customer_name: null,
        customer_type: props.customer_type || '',
        bin_type: props.bin_type || '',
        bin_quantity: parseInt(props.bin_quantity) || 1,
        amount: parseFloat(props.amount) || 0,
        pickup_date: props.pickup_date ? new Date(props.pickup_date).getTime() : null,
        created_at: props.created_at ? new Date(props.created_at).getTime() : null,
        source: props.source || 'mobile_app',
        company_name: null,
        zoho_status: props.zoho_status || 'pending',
        gps_source: 'geocoded'  // Mark as geocoded (not real GPS)
      },
      geometry: {
        x: feature.geometry.coordinates[0],
        y: feature.geometry.coordinates[1],
        spatialReference: { wkid: 4326 }
      }
    };
  });
}

// Convert MongoDB records to ArcGIS features
function convertMongoToArcGIS(records) {
  return records.map((record) => {
    const amounts = [
      record.amount_r1, record.amount_r2, record.amount_r3,
      record.amount_c1, record.amount_c2, record.amount_c3
    ].filter(a => a && a > 0);
    const amount = amounts.length > 0 ? amounts[0] : 3000;
    
    return {
      attributes: {
        building_id: record.buildingId || '',
        customer_name: null,
        customer_type: record.customer_type || '',
        bin_type: record.bin_type || '',
        bin_quantity: parseInt(record.bin_qty_per_pickup) || 1,
        amount: amount,
        pickup_date: record.pick_up_date ? new Date(record.pick_up_date).getTime() : null,
        created_at: record.createdAt ? new Date(record.createdAt).getTime() : null,
        source: 'mobile_app',
        company_name: null,
        zoho_status: record.zohoInvoiceId ? 'invoiced' : 'pending',
        gps_source: 'mobile_gps'  // Mark as real GPS
      },
      geometry: {
        x: parseFloat(record.longitude),
        y: parseFloat(record.latitude),
        spatialReference: { wkid: 4326 }
      }
    };
  });
}

// Main restore function
async function restoreAndSync() {
  const client = new MongoClient(MONGODB_URI);
  
  try {
    console.log('='.repeat(60));
    console.log('RESTORE ALL RECORDS TO ARCGIS (NO DEDUPLICATION)');
    console.log('='.repeat(60));
    console.log(`Time: ${new Date().toISOString()}`);
    console.log('');
    
    // Load original GeoJSON
    console.log('📂 Loading original GeoJSON file...');
    const geojsonData = JSON.parse(fs.readFileSync(GEOJSON_PATH, 'utf8'));
    const originalFeatures = convertGeoJSONToArcGIS(geojsonData.features);
    console.log(`📊 Loaded ${originalFeatures.length} original geocoded features`);
    
    // Connect to MongoDB for new GPS records
    await client.connect();
    console.log('✅ Connected to MongoDB');
    
    const db = client.db('arcgis');
    const collection = db.collection('formsubmissions');
    
    // Query for records with valid GPS coordinates
    const records = await collection.find({
      latitude: { $gt: 0 },
      longitude: { $gt: 0 }
    }).sort({ createdAt: -1 }).toArray();
    
    console.log(`📊 Found ${records.length} new records with real GPS coordinates`);
    
    // Convert new records
    const newFeatures = convertMongoToArcGIS(records);
    
    // Combine ALL features - no deduplication
    const allFeatures = [...originalFeatures, ...newFeatures];
    
    console.log('');
    console.log(`📊 Total features to upload: ${allFeatures.length}`);
    console.log(`   - Original geocoded records: ${originalFeatures.length}`);
    console.log(`   - New GPS records: ${newFeatures.length}`);
    
    // Get ArcGIS token
    arcgisToken = await getArcGISToken();
    
    // Delete existing features
    await deleteAllFeatures(arcgisToken);
    
    // Add features in batches
    const batchSize = 100;
    let totalAdded = 0;
    
    for (let i = 0; i < allFeatures.length; i += batchSize) {
      const batch = allFeatures.slice(i, i + batchSize);
      console.log(`📤 Adding batch ${Math.floor(i/batchSize) + 1}/${Math.ceil(allFeatures.length/batchSize)} (${batch.length} features)`);
      const result = await addFeatures(arcgisToken, batch);
      totalAdded += result.successCount;
      
      // Small delay between batches
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    
    console.log('');
    console.log('='.repeat(60));
    console.log('RESTORE COMPLETE');
    console.log('='.repeat(60));
    console.log(`Total features restored: ${totalAdded}`);
    console.log(`Expected: ${allFeatures.length} (603 + ${newFeatures.length} = ${603 + newFeatures.length})`);
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  } finally {
    await client.close();
    console.log('✅ MongoDB connection closed');
  }
}

// Run restore
restoreAndSync();
