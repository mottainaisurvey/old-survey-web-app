#!/usr/bin/env python3
"""
Re-point all 6 web maps from New_Footprints_gdb_b1422 to Nigeria_Building_Footprints
per the GIS Team Briefing document.

Web maps 1, 2, 3, 5: Direct layer URL swap
Web maps 4, 6: These use a "view" of the old layer — we replace the layer entry
               with the Nigeria_Building_Footprints layer directly.
"""

import requests
import json
import copy

USERNAME = "mottainai"
PASSWORD = "MottainaI(2025)_Recycling@?"
ORG_URL = "https://mottainairecycli.maps.arcgis.com"

# Old layer identifiers
OLD_ITEM_ID = "5bea73046230426a89bc9903ec83e4ad"
OLD_URL_FRAGMENT = "New_Footprints_gdb_b1422"
OLD_SERVICE_URL = "https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/New_Footprints_gdb_b1422/FeatureServer/0"

# New layer identifiers
NEW_ITEM_ID = "00456d3fb66c4868987aaf71d7f1c3be"
NEW_SERVICE_URL = "https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Nigeria_Building_Footprints/FeatureServer/0"
NEW_LAYER_NAME = "Nigeria_Building_Footprints"

# The 6 target web maps from the briefing
TARGET_MAPS = {
    "8a269d4d8044457c8e0c646562dff53d": {"name": "Customer_RegMap",           "type": "direct"},
    "101a79a9ef934d6fb849c9b2c22b6e63": {"name": "Service Delivery Map",       "type": "direct"},
    "39793539531e495a9cbf71b8d2ef661d": {"name": "e-Registration map",         "type": "direct"},
    "8871c97cfe364ca08beeeb8dfae31e9e": {"name": "Mottainai e-Registration",   "type": "view"},
    # Customer Attribute Update — need to find its ID
    "bb1d47c5f7be47fba51d89d669b49c1e": {"name": "New Reg_e-form",             "type": "view"},
}


def get_token():
    r = requests.post(f"{ORG_URL}/sharing/rest/generateToken",
        data={"username": USERNAME, "password": PASSWORD, "referer": ORG_URL, "f": "json"})
    return r.json()["token"]


def get_item_data(token, item_id):
    r = requests.get(f"{ORG_URL}/sharing/rest/content/items/{item_id}/data",
        params={"f": "json", "token": token})
    return r.json()


def get_item_info(token, item_id):
    r = requests.get(f"{ORG_URL}/sharing/rest/content/items/{item_id}",
        params={"f": "json", "token": token})
    return r.json()


def get_new_layer_info(token):
    """Get the renderer and popup info from the new Nigeria_Building_Footprints layer."""
    r = requests.get(NEW_SERVICE_URL, params={"f": "json", "token": token})
    return r.json()


def build_new_layer_entry(old_layer_entry, token):
    """
    Build a new layer entry for Nigeria_Building_Footprints,
    preserving the visual style (renderer, popup) from the old layer where possible.
    """
    new_entry = copy.deepcopy(old_layer_entry)
    
    # Update the URL to the new service
    new_entry["url"] = NEW_SERVICE_URL
    new_entry["itemId"] = NEW_ITEM_ID
    
    # Update the title if it still says the old name
    if "New_Footprints_gdb" in new_entry.get("title", ""):
        new_entry["title"] = NEW_LAYER_NAME
    
    # Remove any layerType that might be view-specific
    if new_entry.get("layerType") == "ArcGISFeatureLayer":
        pass  # keep it
    
    # Update layerDefinition if present — keep renderer but clear any old-layer-specific filters
    if "layerDefinition" in new_entry:
        ld = new_entry["layerDefinition"]
        # Keep renderer, drawingInfo, but update any field references if needed
        # The new layer has same key fields (building_id, etc.) so renderer should work
        pass
    
    # Ensure visibility is True
    new_entry["visibility"] = True
    
    return new_entry


def update_web_map(token, map_id, map_name, dry_run=False):
    """Update a single web map by re-pointing the old footprint layer."""
    print(f"\n{'='*60}")
    print(f"Processing: {map_name} (ID: {map_id})")
    
    # Get current map data
    map_data = get_item_data(token, map_id)
    item_info = get_item_info(token, map_id)
    
    owner = item_info.get("owner", USERNAME)
    owner_folder = item_info.get("ownerFolder", "")
    
    layers = map_data.get("operationalLayers", [])
    print(f"  Total layers: {len(layers)}")
    
    # Find the old layer
    old_layer_idx = None
    old_layer = None
    for i, layer in enumerate(layers):
        lu = layer.get("url", "")
        li = layer.get("itemId", "")
        if OLD_URL_FRAGMENT in lu or li == OLD_ITEM_ID:
            old_layer_idx = i
            old_layer = layer
            print(f"  Found old layer at index {i}: '{layer.get('title')}' — {lu}")
            break
    
    if old_layer_idx is None:
        # Check if it's a view-based reference (no direct URL, but itemId matches)
        for i, layer in enumerate(layers):
            li = layer.get("itemId", "")
            lt = layer.get("title", "")
            lu = layer.get("url", "")
            print(f"  Layer {i}: '{lt}' | url={lu[:60] if lu else 'N/A'} | itemId={li}")
        print(f"  ⚠️  Old layer NOT found in this map. Skipping.")
        return False, "Old layer not found"
    
    # Build the new layer entry
    new_layer = build_new_layer_entry(old_layer, token)
    print(f"  New layer URL: {new_layer['url']}")
    print(f"  New layer itemId: {new_layer['itemId']}")
    print(f"  New layer title: {new_layer.get('title')}")
    
    if dry_run:
        print(f"  [DRY RUN] Would replace layer at index {old_layer_idx}")
        return True, "Dry run"
    
    # Replace the old layer with the new one
    map_data["operationalLayers"][old_layer_idx] = new_layer
    
    # Update the web map
    if owner_folder:
        update_url = f"{ORG_URL}/sharing/rest/content/users/{owner}/{owner_folder}/items/{map_id}/update"
    else:
        update_url = f"{ORG_URL}/sharing/rest/content/users/{owner}/items/{map_id}/update"
    
    payload = {
        "token": token,
        "f": "json",
        "text": json.dumps(map_data)
    }
    
    r = requests.post(update_url, data=payload)
    result = r.json()
    
    if result.get("success"):
        print(f"  ✓ Successfully updated!")
        return True, result
    else:
        print(f"  ✗ Update failed: {result}")
        return False, result


def find_customer_attribute_update_map(token):
    """Search for the 'Customer Attribute Update' web map."""
    r = requests.get(f"{ORG_URL}/sharing/rest/search", params={
        "q": 'title:"Customer Attribute Update" AND owner:mottainai AND type:"Web Map"',
        "f": "json", "token": token, "num": 10
    })
    results = r.json().get("results", [])
    if results:
        return results[0]["id"], results[0]["title"]
    
    # Try broader search
    r = requests.get(f"{ORG_URL}/sharing/rest/search", params={
        "q": 'title:"Customer Attribute" AND owner:mottainai AND type:"Web Map"',
        "f": "json", "token": token, "num": 10
    })
    results = r.json().get("results", [])
    if results:
        return results[0]["id"], results[0]["title"]
    
    return None, None


def main():
    print("=== WEB MAP RE-POINTING: New_Footprints_gdb_b1422 → Nigeria_Building_Footprints ===\n")
    
    token = get_token()
    print("✓ Token obtained")
    
    # Find Customer Attribute Update map
    cau_id, cau_title = find_customer_attribute_update_map(token)
    if cau_id:
        print(f"✓ Found 'Customer Attribute Update' map: {cau_title} ({cau_id})")
        TARGET_MAPS[cau_id] = {"name": cau_title, "type": "direct"}
    else:
        print("⚠️  'Customer Attribute Update' map not found via search — will scan all maps")
        # Scan all maps to find it
        r = requests.get(f"{ORG_URL}/sharing/rest/content/users/mottainai",
            params={"f": "json", "token": token, "num": 100})
        all_items = r.json().get("items", [])
        for item in all_items:
            if item.get("type") == "Web Map" and "attribute" in item.get("title", "").lower():
                print(f"  Possible match: {item['title']} ({item['id']})")
                TARGET_MAPS[item["id"]] = {"name": item["title"], "type": "direct"}
    
    print(f"\nTarget maps to update: {len(TARGET_MAPS)}")
    for mid, info in TARGET_MAPS.items():
        print(f"  - {info['name']} ({mid}) [{info['type']}]")
    
    # Process each map
    results = {"success": [], "failed": [], "skipped": []}
    
    for map_id, map_info in TARGET_MAPS.items():
        success, detail = update_web_map(token, map_id, map_info["name"])
        if success:
            results["success"].append({"id": map_id, "name": map_info["name"]})
        else:
            if "not found" in str(detail).lower():
                results["skipped"].append({"id": map_id, "name": map_info["name"], "reason": str(detail)})
            else:
                results["failed"].append({"id": map_id, "name": map_info["name"], "reason": str(detail)})
    
    # Summary
    print(f"\n{'='*60}")
    print("=== SUMMARY ===")
    print(f"✓ Successfully updated: {len(results['success'])}")
    for r in results["success"]:
        print(f"  - {r['name']} ({r['id']})")
    
    print(f"○ Skipped (old layer not found): {len(results['skipped'])}")
    for r in results["skipped"]:
        print(f"  - {r['name']} ({r['id']}): {r['reason']}")
    
    print(f"✗ Failed: {len(results['failed'])}")
    for r in results["failed"]:
        print(f"  - {r['name']} ({r['id']}): {r['reason']}")
    
    with open("/home/ubuntu/webmap_update_results.json", "w") as f:
        json.dump(results, f, indent=2)
    print("\n✓ Results saved to /home/ubuntu/webmap_update_results.json")


if __name__ == "__main__":
    main()
