"""
Upload FCT Abuja building polygons from MongoDB to ArcGIS Feature Service.
Appends to existing New_Footprints_gdb_b1422 layer (which already has Oyo + Lagos data).

ArcGIS addFeatures endpoint accepts up to 2000 features per request.
Polygons are stored in MongoDB as GeoJSON (WGS84) with coordinates [[lon,lat], ...]
ArcGIS expects rings in Web Mercator (EPSG:3857) OR WGS84 with spatialReference wkid:4326.
We'll send WGS84 directly to avoid coordinate conversion.
"""

import pymongo
import requests
import json
import time
import math
import sys
import os
from datetime import datetime

# ArcGIS config
ARCGIS_BASE_URL = "https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/New_Footprints_gdb_b1422/FeatureServer/0"
ARCGIS_API_KEY = "AAPTxy8BH1VEsoebNVZXo8HurDkT4HeplNOm_pLCsV2-wHXD7esJFqWCGo3oDxTaOVO68fIzhjQ4gSKqccl-uynuHunhlN5t3E_x5N010mOKYQRyFm3vYXqvila3dJ3Ax81DMK2WyxFt6mqhwzxdkdhmm7USv7-cQi07L_22-MTRC95Rns1BHueP3kR_yXyAyh1WEFAm9Q7KFELPkRpT_5cjWvbDo2rWZhtHOb5xFr_7bOA.AT1_n5wNkDcc"

# MongoDB config
MONGO_URI = "mongodb://127.0.0.1:27017/arcgis"

# Batch size (ArcGIS max per request)
BATCH_SIZE = 2000

# Progress log
LOG_FILE = "/tmp/arcgis_upload.log"

def log(msg):
    ts = datetime.now().strftime("%H:%M:%S")
    line = f"[{ts}] {msg}"
    print(line, flush=True)
    with open(LOG_FILE, "a") as f:
        f.write(line + "\n")

def building_to_arcgis_feature(b):
    """Convert a MongoDB building document to ArcGIS feature format."""
    polygon = b.get("polygon")
    if not polygon or polygon.get("type") != "Polygon":
        return None
    
    coords = polygon.get("coordinates", [])
    if not coords or not coords[0]:
        return None
    
    # GeoJSON coordinates are [[lon, lat], ...] — ArcGIS rings use same order
    rings = coords  # Already in [[lon,lat], ...] format
    
    full_address = b.get("address") or ""
    short_address = full_address[:50] if full_address else None  # address field: max 50 chars
    lga_name = b.get("lgaName") or ""
    # Extract district from buildingId e.g. MOTTAINAI-MAITAMA-000001 -> MAITAMA
    building_id = b.get("buildingId") or ""
    parts = building_id.split("-")
    district = parts[1] if len(parts) >= 3 else ""
    
    return {
        "geometry": {
            "rings": rings,
            "spatialReference": {"wkid": 4326}
        },
        "attributes": {
            "building_id": (b.get("buildingId") or "")[:50],
            "business_name": (b.get("buildingName") or "")[:50] or None,
            "cust_phone": None,
            "customer_email": None,
            "address": short_address,          # max 50 chars
            "address2": full_address[:250] or None,  # full address up to 250 chars
            "Zone": None,                      # smallint — leave null for FCT data
            "Z_Name": lga_name[:50] or None,   # LGA name (Bwari, Maitama, etc.)
            "district_name": district[:50] or None,
            "socio_economic_groups": None,
        }
    }

def upload_batch(features, batch_num, total_batches):
    """Upload a batch of features to ArcGIS."""
    url = f"{ARCGIS_BASE_URL}/addFeatures"
    
    payload = {
        "features": json.dumps(features),
        "token": ARCGIS_API_KEY,
        "f": "json"
    }
    
    max_retries = 3
    for attempt in range(max_retries):
        try:
            response = requests.post(url, data=payload, timeout=120)
            if response.status_code == 200:
                result = response.json()
                if "error" in result:
                    log(f"  Batch {batch_num}/{total_batches} ERROR: {result['error']}")
                    return 0
                
                add_results = result.get("addResults", [])
                success_count = sum(1 for r in add_results if r.get("success"))
                fail_count = len(add_results) - success_count
                
                if fail_count > 0:
                    log(f"  Batch {batch_num}/{total_batches}: {success_count} OK, {fail_count} FAILED")
                    # Log first failure reason
                    for r in add_results:
                        if not r.get("success"):
                            log(f"    Failure: {r.get('error', {}).get('description', 'unknown')}")
                            break
                
                return success_count
            else:
                log(f"  Batch {batch_num}/{total_batches} HTTP {response.status_code} (attempt {attempt+1})")
                if attempt < max_retries - 1:
                    time.sleep(5 * (attempt + 1))
        except Exception as e:
            log(f"  Batch {batch_num}/{total_batches} exception: {e} (attempt {attempt+1})")
            if attempt < max_retries - 1:
                time.sleep(10)
    
    return 0

def main():
    log("=" * 60)
    log("FCT Abuja → ArcGIS Upload Starting")
    log("=" * 60)
    
    # Connect to MongoDB
    log("Connecting to MongoDB...")
    client = pymongo.MongoClient(MONGO_URI)
    db = client["arcgis"]
    col = db["buildings"]
    
    # Count buildings with polygons
    total = col.count_documents({"polygon": {"$exists": True}, "buildingId": {"$regex": "^MOTTAINAI-"}})
    log(f"FCT Abuja buildings with polygons: {total:,}")
    
    # Check how many are already in ArcGIS (to support resume)
    resume_from = 0
    resume_file = "/tmp/arcgis_upload_progress.json"
    if os.path.exists(resume_file):
        with open(resume_file) as f:
            progress = json.load(f)
            resume_from = progress.get("uploaded", 0)
            log(f"Resuming from offset {resume_from:,} (previously uploaded)")
    
    total_batches = math.ceil((total - resume_from) / BATCH_SIZE)
    log(f"Batches to upload: {total_batches:,} (batch size: {BATCH_SIZE})")
    log("")
    
    # Fetch and upload in batches
    cursor = col.find(
        {"polygon": {"$exists": True}, "buildingId": {"$regex": "^MOTTAINAI-"}},
        {"buildingId": 1, "buildingName": 1, "address": 1, "lgaName": 1, "polygon": 1}
    ).skip(resume_from).batch_size(BATCH_SIZE)
    
    total_uploaded = resume_from
    batch_num = 0
    batch = []
    start_time = time.time()
    
    for doc in cursor:
        feature = building_to_arcgis_feature(doc)
        if feature:
            batch.append(feature)
        
        if len(batch) >= BATCH_SIZE:
            batch_num += 1
            count = upload_batch(batch, batch_num, total_batches)
            total_uploaded += count
            batch = []
            
            # Save progress
            with open(resume_file, "w") as f:
                json.dump({"uploaded": total_uploaded}, f)
            
            # Progress report every 10 batches
            if batch_num % 10 == 0:
                elapsed = time.time() - start_time
                rate = (total_uploaded - resume_from) / elapsed if elapsed > 0 else 0
                remaining = (total - total_uploaded) / rate if rate > 0 else 0
                log(f"Progress: {total_uploaded:,}/{total:,} ({100*total_uploaded/total:.1f}%) | "
                    f"Rate: {rate:.0f}/s | ETA: {remaining/60:.1f} min")
            
            # Small delay to avoid rate limiting
            time.sleep(0.2)
    
    # Upload final partial batch
    if batch:
        batch_num += 1
        count = upload_batch(batch, batch_num, total_batches)
        total_uploaded += count
    
    elapsed = time.time() - start_time
    log("")
    log("=" * 60)
    log(f"UPLOAD COMPLETE")
    log(f"Total uploaded: {total_uploaded:,} / {total:,}")
    log(f"Time taken: {elapsed/60:.1f} minutes")
    log("=" * 60)
    
    # Clean up progress file
    if os.path.exists(resume_file):
        os.remove(resume_file)
    
    client.close()

if __name__ == "__main__":
    main()
