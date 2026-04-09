# ArcGIS Layer Migration Scripts

## Context

On **9 April 2026**, the Mottainai ArcGIS organization completed a building footprint layer replacement:

- **Old layer (retired):** `New_Footprints_gdb_b1422` / `New_Footprints_gdb`
- **New layer (active):** `Nigeria_Building_Footprints`
- **Relationship class:** `Building_Footprints_Customers` — one-to-many between `Nigeria_Building_Footprints.building_id` → `Customer_Layer_gdb.building_id`

This migration was required because the old external footprint service (`services.arcgis.com/4SrAYCaubJDWUxZq`) was disabled, and the internal `New_Footprints_gdb_b1422` layer was retired in favour of the new `Nigeria_Building_Footprints` layer.

---

## Changes Made

### 1. Web Maps Re-pointed (7 maps total)

All web maps containing the old footprint layer were updated to use `Nigeria_Building_Footprints` with a yellow fill renderer (`[255, 255, 0, 180]` with orange outline):

| Web Map | Action |
|---------|--------|
| Customer_RegMap | Re-pointed + yellow renderer |
| Service Delivery Map | Re-pointed + yellow renderer |
| e-Registration map | Re-pointed + yellow renderer |
| Mottainai e-Registration | Re-pointed + yellow renderer |
| New Reg_e-form | Re-pointed + yellow renderer |
| Customer_Enlistment Map | Re-pointed + yellow renderer |
| Property Tag Map | Re-pointed + yellow renderer |

### 2. Survey123 Forms Updated (32 forms)

All forms using `pulldata("@layer")` were updated:

- **Fields from `Nigeria_Building_Footprints` directly:** `building_id`, `address`, `first_name`
- **Fields from `Customer_Layer_gdb` via relationship:** `socio_economic_groups`, `cust_phone`, `customer_email`, `Zone`

The `Customer_Layer_gdb` fields are queried using a `where` clause: `concat("building_id='", ${building_id}, "'")` — leveraging the existing one-to-many relationship class.

### 3. Codebase Updated

All hardcoded references to `New_Footprints_gdb_b1422` in the server codebase were updated to `Nigeria_Building_Footprints`:

- `server.js` — `ARCGIS_FOOTPRINT_URL` constant
- `src/services/arcgisWriteBack.js` — `POLYGON_LAYER_URL` constant
- `arcgisBackfill.mjs`, `arcgis_backfill.mjs`, `check_polygon_schema.mjs`, `cleanup_correct.mjs`, `cleanup_test_buildings.mjs` — utility scripts

---

## Scripts

| Script | Purpose |
|--------|---------|
| `repoint_webmaps.py` | Re-points web maps from old layer to Nigeria_Building_Footprints |
| `fix_webmap_renderers.py` | Adds yellow fill renderer to Nigeria_Building_Footprints in web maps |
| `fix_forms_pulldata.py` | Updates Survey123 form pulldata URLs and adds Customer_Layer_gdb queries |

All scripts require ArcGIS credentials set as `USERNAME` / `PASSWORD` constants at the top of each file.
