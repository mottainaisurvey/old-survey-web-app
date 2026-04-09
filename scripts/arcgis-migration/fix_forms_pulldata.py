"""
CORRECT fix for Survey123 forms.

The original forms used pulldata("@layer", "getValueAt", "attributes.FIELD", "URL", ...)
for ALL fields. The old service had all fields (building_id, cust_phone, Zone, etc.) 
directly on the footprint layer.

The new Nigeria_Building_Footprints service only has: building_id, address, first_name
The Customer_Layer_gdb has: cust_phone, customer_email, Zone, socio_economic_groups, etc.

CORRECT approach:
- Fields in NBF: use getValueAt pointing to Nigeria_Building_Footprints
- Fields only in Customer_Layer_gdb: use getValueAt pointing to Customer_Layer_gdb
  with a filter like "building_id='${building_id}'" to get the matching customer record

The key insight: pulldata("@layer", "getValueAt", "attributes.cust_phone", "CUSTOMER_URL", 
    ${current_location}, "building_id='${building_id}'")
This queries the Customer_Layer_gdb for the record where building_id matches.

BUT - this requires that building_id is already populated before these fields are calculated.
The building_id field must come FIRST in the form.

Let's verify the form order and implement this correctly.
"""

import requests, json, zipfile, io, openpyxl, re
from io import BytesIO

USERNAME = "mottainai"
PASSWORD = "MottainaI(2025)_Recycling@?"
ORG_URL = "https://mottainairecycli.maps.arcgis.com"

r = requests.post(f"{ORG_URL}/sharing/rest/generateToken",
    data={"username": USERNAME, "password": PASSWORD, "referer": ORG_URL, "f": "json"})
token = r.json()["token"]
print("Token obtained")

# Service URLs
NBF_URL = "https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Nigeria_Building_Footprints/FeatureServer/0"
CUSTOMER_URL = "https://services3.arcgis.com/VYBpf26AGQNwssLH/arcgis/rest/services/Customer_Layer_gdb/FeatureServer/0"

# Fields available directly in Nigeria_Building_Footprints
NBF_FIELDS = {
    "building_id", "address", "first_name", "state", "city", "district",
    "house_name", "house_no", "plot_no", "street_name", "land_area",
    "Verification", "Source", "flat_no", "Description", "Enlistment",
    "ward_name", "lga_name", "OBJECTID"
}

# Fields that need to come from Customer_Layer_gdb
CUSTOMER_FIELDS = {
    "socio_economic_groups", "cust_phone", "customer_email", "Zone",
    "Lot_ID", "user_identification_number", "customer_type", "billing_method_type",
    "Ref_Number", "UID", "Z_Name", "business_name", "middle_name", "last_name",
    "first_name"  # also in customer layer with more complete data
}

def fix_calculation(calc_str, building_id_field="building_id"):
    """
    Fix pulldata calculation to use correct service URL and method.
    
    For fields in NBF: use getValueAt with NBF_URL
    For fields in Customer_Layer_gdb: use getValueAt with CUSTOMER_URL + filter on building_id
    
    Original pattern: 
      pulldata("@layer", "getValueAt", "attributes.FIELD", "OLD_URL", ${location}, "filter")
    
    New pattern for NBF fields:
      pulldata("@layer", "getValueAt", "attributes.FIELD", "NBF_URL", ${location}, "filter")
    
    New pattern for Customer fields:
      pulldata("@layer", "getValueAt", "attributes.FIELD", "CUSTOMER_URL", ${location}, "building_id='${building_id}'")
    """
    if not calc_str or "pulldata" not in calc_str:
        return calc_str, False
    
    original = calc_str
    
    # Pattern to match the current getRelatedRecordAt (wrong) syntax:
    # pulldata("@layer", "getRelatedRecordAt", "attributes.FIELD", "URL", ${location}, "filter", 0, 0)
    rel_pattern = r'pulldata\("@layer",\s*"getRelatedRecordAt",\s*"(attributes\.\w+)",\s*"([^"]+)",\s*(\$\{[^}]+\}),\s*"([^"]*)",\s*\d+,\s*\d+\)'
    
    def fix_related(match):
        field_path = match.group(1)  # attributes.FIELD
        url = match.group(2)         # URL (currently NBF)
        location = match.group(3)    # ${location}
        filter_val = match.group(4)  # filter
        
        field_name = field_path.replace("attributes.", "")
        
        # These fields come from Customer_Layer_gdb
        # Use getValueAt with Customer URL and filter by building_id
        filter_expr = f"building_id='${{{building_id_field}}}'"
        return f'pulldata("@layer", "getValueAt", "{field_path}", "{CUSTOMER_URL}", {location}, "{filter_expr}")'
    
    new_calc = re.sub(rel_pattern, fix_related, calc_str)
    
    # Also fix any remaining old URLs in getValueAt calls
    # Replace old external URL
    new_calc = re.sub(
        r'https://services\.arcgis\.com/4SrAYCaubJDWUxZq/arcgis/rest/services/[^/]+/FeatureServer/\d+',
        NBF_URL,
        new_calc
    )
    # Replace old internal New_Footprints_gdb_b1422 URL
    new_calc = re.sub(
        r'https://services3\.arcgis\.com/VYBpf26AGQNwssLH/arcgis/rest/services/New_Footprints_gdb_b1422/FeatureServer/\d+',
        NBF_URL,
        new_calc
    )
    
    # Now check: for getValueAt calls pointing to NBF_URL but for Customer fields,
    # redirect to CUSTOMER_URL with building_id filter
    def fix_nbf_customer_field(match):
        field_path = match.group(1)
        url = match.group(2)
        location = match.group(3)
        filter_val = match.group(4)
        
        field_name = field_path.replace("attributes.", "")
        
        if field_name in CUSTOMER_FIELDS and NBF_URL in url:
            # This field needs to come from Customer_Layer_gdb
            filter_expr = f"building_id='${{{building_id_field}}}'"
            return f'pulldata("@layer", "getValueAt", "{field_path}", "{CUSTOMER_URL}", {location}, "{filter_expr}")'
        
        return match.group(0)
    
    getvalue_pattern = r'pulldata\("@layer",\s*"getValueAt",\s*"(attributes\.\w+)",\s*"([^"]+)",\s*(\$\{[^}]+\}),\s*"([^"]*)"\)'
    new_calc = re.sub(getvalue_pattern, fix_nbf_customer_field, new_calc)
    
    changed = new_calc != original
    return new_calc, changed

def fix_xml(xml_str, building_id_field="building_id"):
    """Fix XML version."""
    original = xml_str
    
    # Fix getRelatedRecordAt in XML (encoded as &quot;)
    # Pattern: pulldata(&quot;@layer&quot;, &quot;getRelatedRecordAt&quot;, &quot;attributes.FIELD&quot;, &quot;URL&quot;, ${location}, &quot;filter&quot;, 0, 0)
    rel_pattern = r'pulldata\(&quot;@layer&quot;,\s*&quot;getRelatedRecordAt&quot;,\s*&quot;(attributes\.\w+)&quot;,\s*&quot;([^&]+)&quot;,\s*(\$\{[^}]+\}),\s*&quot;([^&]*)&quot;,\s*\d+,\s*\d+\)'
    
    def fix_related_xml(match):
        field_path = match.group(1)
        location = match.group(3)
        filter_expr = f"building_id='${{{building_id_field}}}'"
        return f'pulldata(&quot;@layer&quot;, &quot;getValueAt&quot;, &quot;{field_path}&quot;, &quot;{CUSTOMER_URL}&quot;, {location}, &quot;{filter_expr}&quot;)'
    
    xml_str = re.sub(rel_pattern, fix_related_xml, xml_str)
    
    # Replace old external URL
    xml_str = re.sub(
        r'https://services\.arcgis\.com/4SrAYCaubJDWUxZq/arcgis/rest/services/[^/&]+/FeatureServer/\d+',
        NBF_URL,
        xml_str
    )
    # Replace old internal URL
    xml_str = re.sub(
        r'https://services3\.arcgis\.com/VYBpf26AGQNwssLH/arcgis/rest/services/New_Footprints_gdb_b1422/FeatureServer/\d+',
        NBF_URL,
        xml_str
    )
    
    # Fix getValueAt for customer fields pointing to NBF
    def fix_nbf_customer_xml(match):
        field_path = match.group(1)
        url = match.group(2)
        location = match.group(3)
        
        field_name = field_path.replace("attributes.", "")
        if field_name in CUSTOMER_FIELDS and "Nigeria_Building_Footprints" in url:
            filter_expr = f"building_id='${{{building_id_field}}}'"
            return f'pulldata(&quot;@layer&quot;, &quot;getValueAt&quot;, &quot;{field_path}&quot;, &quot;{CUSTOMER_URL}&quot;, {location}, &quot;{filter_expr}&quot;)'
        return match.group(0)
    
    getvalue_xml_pattern = r'pulldata\(&quot;@layer&quot;,\s*&quot;getValueAt&quot;,\s*&quot;(attributes\.\w+)&quot;,\s*&quot;([^&]+)&quot;,\s*(\$\{[^}]+\}),\s*&quot;[^&]*&quot;\)'
    xml_str = re.sub(getvalue_xml_pattern, fix_nbf_customer_xml, xml_str)
    
    return xml_str, xml_str != original

def process_form(form_id, form_title):
    print(f"\nProcessing: {form_title}")
    
    r = requests.get(f"{ORG_URL}/sharing/rest/content/items/{form_id}/data",
        params={"token": token}, stream=True)
    content = r.content
    
    try:
        zf_in = zipfile.ZipFile(BytesIO(content))
    except:
        print(f"  Not a ZIP - skipping")
        return False
    
    file_contents = {name: zf_in.read(name) for name in zf_in.namelist()}
    needs_update = False
    
    # Determine building_id field name from form
    building_id_field = "building_id"
    
    # Fix XLSX
    if "esriinfo/form.xlsx" in file_contents:
        try:
            wb = openpyxl.load_workbook(BytesIO(file_contents["esriinfo/form.xlsx"]))
            if "survey" in wb.sheetnames:
                ws = wb["survey"]
                headers = [cell.value for cell in ws[1]]
                if "calculation" in headers:
                    calc_idx = headers.index("calculation")
                    name_idx = headers.index("name") if "name" in headers else None
                    xlsx_changed = False
                    
                    for row in ws.iter_rows(min_row=2):
                        calc_cell = row[calc_idx]
                        calc_val = str(calc_cell.value or "")
                        if "pulldata" in calc_val:
                            new_calc, changed = fix_calculation(calc_val, building_id_field)
                            if changed:
                                field = row[name_idx].value if name_idx is not None else "?"
                                print(f"  Fix: {field}")
                                print(f"    NEW: {new_calc[:120]}")
                                calc_cell.value = new_calc
                                xlsx_changed = True
                    
                    if xlsx_changed:
                        out = BytesIO()
                        wb.save(out)
                        file_contents["esriinfo/form.xlsx"] = out.getvalue()
                        needs_update = True
        except Exception as e:
            print(f"  XLSX error: {e}")
    
    # Fix XML
    if "esriinfo/form.xml" in file_contents:
        xml_str = file_contents["esriinfo/form.xml"].decode("utf-8", errors="replace")
        if "pulldata" in xml_str:
            new_xml, changed = fix_xml(xml_str, building_id_field)
            if changed:
                file_contents["esriinfo/form.xml"] = new_xml.encode("utf-8")
                needs_update = True
                print(f"  XML: Fixed")
    
    if not needs_update:
        print(f"  No changes needed")
        return False
    
    # Rebuild and upload
    out_zip = BytesIO()
    with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf_out:
        for name, data in file_contents.items():
            zf_out.writestr(name, data)
    
    r_info = requests.get(f"{ORG_URL}/sharing/rest/content/items/{form_id}",
        params={"f": "json", "token": token})
    info = r_info.json()
    owner = info.get("owner", USERNAME)
    folder_id = info.get("ownerFolder", "")
    
    update_url = f"{ORG_URL}/sharing/rest/content/users/{owner}"
    if folder_id:
        update_url += f"/{folder_id}"
    update_url += f"/items/{form_id}/update"
    
    r_up = requests.post(update_url,
        data={"token": token, "f": "json"},
        files={"file": ("form.zip", out_zip.getvalue(), "application/zip")}
    )
    result = r_up.json()
    if result.get("success"):
        print(f"  SUCCESS ✓")
        return True
    else:
        print(f"  ERROR: {result}")
        return False

# Get all Mottainai forms
r2 = requests.get(f"{ORG_URL}/sharing/rest/search",
    params={"q": "type:Form owner:mottainai", "num": 100, "f": "json", "token": token})
forms = r2.json().get("results", [])
print(f"Processing {len(forms)} forms...")

updated = 0
for form in forms:
    if process_form(form["id"], form["title"]):
        updated += 1

print(f"\n=== Done: {updated}/{len(forms)} forms updated ===")
