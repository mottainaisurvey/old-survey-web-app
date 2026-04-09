import requests, json, copy

USERNAME = "mottainai"
PASSWORD = "MottainaI(2025)_Recycling@?"
ORG_URL = "https://mottainairecycli.maps.arcgis.com"

# Get token
r = requests.post(f"{ORG_URL}/sharing/rest/generateToken",
    data={"username": USERNAME, "password": PASSWORD, "referer": ORG_URL, "f": "json"})
token = r.json()["token"]
print(f"Token obtained: {token[:20]}...")

# Yellow renderer to apply to Nigeria_Building_Footprints
YELLOW_RENDERER = {
    "type": "simple",
    "symbol": {
        "type": "esriSFS",
        "style": "esriSFSSolid",
        "color": [255, 255, 0, 180],  # Yellow with slight transparency
        "outline": {
            "type": "esriSLS",
            "style": "esriSLSSolid",
            "color": [255, 165, 0, 255],  # Orange outline
            "width": 1
        }
    },
    "label": "Building Footprint",
    "description": ""
}

# The 6 target web maps from the GIS briefing
# We need to find their IDs
TARGET_MAPS = [
    "Customer_RegMap",
    "Service Delivery Map",
    "e-Registration map",
    "Mottainai e-Registration",
    "Customer Attribute Update",
    "New Reg_e-form"
]

# Search for all web maps in the org
print("\nSearching for target web maps...")
all_maps = {}
for start in [0, 100, 200]:
    r2 = requests.get(f"{ORG_URL}/sharing/rest/search",
        params={
            "q": f"type:\"Web Map\" orgid:mottainairecycli",
            "token": token, "f": "json", "num": 100, "start": start
        })
    results = r2.json().get("results", [])
    for item in results:
        all_maps[item["title"]] = item["id"]
    if len(results) < 100:
        break

print(f"Found {len(all_maps)} web maps total")

# Find matching maps
matched = {}
for target in TARGET_MAPS:
    for title, mid in all_maps.items():
        if target.lower() in title.lower() or title.lower() in target.lower():
            matched[title] = mid
            print(f"  Matched: '{title}' -> {mid}")

# Also add known IDs
KNOWN_IDS = {
    "Customer_RegMap": "8a269d4d8044457c8e0c646562dff53d",
    "Service Delivery Map": "101a79a9ef934d6fb849c9b2c22b6e63",
}
for title, mid in KNOWN_IDS.items():
    if title not in matched:
        matched[title] = mid
        print(f"  Added known: '{title}' -> {mid}")

print(f"\nProcessing {len(matched)} web maps...")

results_summary = []

for map_title, map_id in matched.items():
    print(f"\n--- Processing: {map_title} ({map_id}) ---")
    
    # Get current web map data
    r3 = requests.get(f"{ORG_URL}/sharing/rest/content/items/{map_id}/data",
        params={"token": token, "f": "json"})
    webmap = r3.json()
    
    if "error" in webmap:
        print(f"  ERROR getting map: {webmap['error']}")
        results_summary.append({"map": map_title, "status": "error", "detail": str(webmap["error"])})
        continue
    
    # Find Nigeria_Building_Footprints layer
    modified = False
    for i, layer in enumerate(webmap.get("operationalLayers", [])):
        url = layer.get("url", "")
        title = layer.get("title", "")
        
        if "Nigeria_Building_Footprints" in url or "Nigeria_Building_Footprints" in title:
            print(f"  Found NBF layer: '{title}'")
            
            # Check current renderer
            current_renderer = layer.get("layerDefinition", {}).get("drawingInfo", {}).get("renderer", {})
            if current_renderer:
                current_color = current_renderer.get("symbol", {}).get("color", [])
                print(f"  Current renderer color: {current_color}")
                if current_color == [255, 255, 0, 180]:
                    print(f"  Already has yellow renderer, skipping")
                    results_summary.append({"map": map_title, "status": "already_done"})
                    continue
            else:
                print(f"  No renderer defined - adding yellow renderer")
            
            # Add/update the renderer
            if "layerDefinition" not in layer:
                layer["layerDefinition"] = {}
            if "drawingInfo" not in layer["layerDefinition"]:
                layer["layerDefinition"]["drawingInfo"] = {}
            
            layer["layerDefinition"]["drawingInfo"]["renderer"] = YELLOW_RENDERER
            
            # Also ensure visibility is True
            layer["visibility"] = True
            
            # Set minScale to allow visibility at all zoom levels
            layer["layerDefinition"]["minScale"] = 0
            layer["layerDefinition"]["maxScale"] = 0
            
            modified = True
            print(f"  Applied yellow renderer ✓")
    
    if not modified:
        print(f"  No NBF layer found or no changes needed")
        results_summary.append({"map": map_title, "status": "no_nbf_layer"})
        continue
    
    # Get item info for update
    r4 = requests.get(f"{ORG_URL}/sharing/rest/content/items/{map_id}",
        params={"token": token, "f": "json"})
    item_info = r4.json()
    owner = item_info.get("owner", USERNAME)
    
    # Update the web map
    update_url = f"{ORG_URL}/sharing/rest/content/users/{owner}/items/{map_id}/update"
    update_data = {
        "text": json.dumps(webmap),
        "token": token,
        "f": "json"
    }
    r5 = requests.post(update_url, data=update_data)
    result = r5.json()
    
    if result.get("success"):
        print(f"  UPDATED SUCCESSFULLY ✓")
        results_summary.append({"map": map_title, "status": "updated"})
    else:
        print(f"  UPDATE FAILED: {result}")
        results_summary.append({"map": map_title, "status": "failed", "detail": str(result)})

print("\n\n=== SUMMARY ===")
for r in results_summary:
    status_icon = "✓" if r["status"] in ["updated", "already_done"] else "✗"
    print(f"{status_icon} {r['map']}: {r['status']}")

with open("/home/ubuntu/renderer_fix_results.json", "w") as f:
    json.dump(results_summary, f, indent=2)
print("\nResults saved to /home/ubuntu/renderer_fix_results.json")
