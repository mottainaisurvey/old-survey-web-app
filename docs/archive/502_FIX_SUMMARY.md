# 502 Bad Gateway Fix - Admin Dashboard Backend

**Date:** November 28, 2025  
**Time:** 22:40 UTC  
**Status:** ✅ **RESOLVED**

---

## Problem

Mobile app was showing **502 Bad Gateway** error when trying to load operational lots:

```
Failed to load lots from API: Exception: Failed to load lots: 502 - <html>
<head><title>502 Bad Gateway</title></head>
<body>
<center><h1>502 Bad Gateway</h1></center>
<hr><center>nginx/1.24.0 (Ubuntu)</center>
</body>
</html>
```

---

## Root Cause

The **admin dashboard backend** was not running. The system has two separate backends:

1. **Mobile App Backend** (port 3003) - `/var/www/upwork.kowope.xyz/` - ✅ Was running
2. **Admin Dashboard Backend** (port 3005) - `/var/www/mottainai-dashboard/` - ❌ Was NOT running

The nginx configuration for `admin.kowope.xyz` was proxying API requests to port 3005:

```nginx
location /api/ {
    proxy_pass http://localhost:3005;
```

But there was no process listening on port 3005, causing the 502 error.

---

## Solution

Started the admin dashboard backend on port 3005 using PM2:

```bash
cd /var/www/mottainai-dashboard
PORT=3005 pm2 start dist/index.js --name mottainai-dashboard
pm2 save
```

---

## Verification

### 1. Port 3005 is now listening ✅
```bash
$ netstat -tlnp | grep 3005
tcp6       0      0 :::3005                 :::*                    LISTEN      424555/node
```

### 2. Server is running ✅
```
Server running on http://localhost:3005/
[MongoDB] Connected successfully to: mongodb://127.0.0.1:27017/arcgis
[MongoAuth] Total users in database: 110
```

### 3. Lots API is working ✅
```bash
$ curl 'http://localhost:3005/api/trpc/lots.list?...'
[{"result":{"data":{"json":{"lots":[
  {"id":"69185eebf21dfa8ce0f9a7b2_DIC-087","lotCode":"DIC-087","lotName":"Lot 087",...},
  {"id":"69185eebf21dfa8ce0f9a7b2_DIC-410","lotCode":"DIC-410","lotName":"Lot 410",...},
  {"id":"69185eebf21dfa8ce0f9a7b2_DIC-413","lotCode":"DIC-413","lotName":"Lot 413",...}
],"totalCount":3,...}}}}]
```

### 4. PM2 Status ✅
```
┌────┬────────────────────────┬─────────┬────────┬──────┬───────────┐
│ id │ name                   │ mode    │ pid    │ ↺    │ status    │
├────┼────────────────────────┼─────────┼────────┼──────┼───────────┤
│ 0  │ mottainai-backend      │ fork    │ 420061 │ 6    │ online    │
│ 1  │ mottainai-dashboard    │ default │ 424555 │ 0    │ online    │
└────┴────────────────────────┴─────────┴────────┴──────┴───────────┘
```

---

## System Architecture

```
Mobile App
    ↓
    ├─→ upwork.kowope.xyz (Mobile API)
    │   └─→ Backend: localhost:3003 ✅
    │
    └─→ admin.kowope.xyz (Admin Dashboard)
        └─→ Backend: localhost:3005 ✅ (NOW RUNNING)
```

---

## Impact

### Fixed
- ✅ Mobile app can now load operational lots
- ✅ Admin dashboard API is accessible
- ✅ No more 502 Bad Gateway errors

### No Impact
- ✅ Mobile app backend (port 3003) - still running
- ✅ Zoho Books integration - still working
- ✅ Database - no changes
- ✅ AWS S3 - no changes

---

## Configuration Details

### Admin Dashboard Backend
- **Location:** `/var/www/mottainai-dashboard/`
- **Entry Point:** `dist/index.js`
- **Port:** 3005
- **PM2 Process Name:** `mottainai-dashboard`
- **Database:** MongoDB (arcgis)
- **Users:** 110 users in database

### Nginx Configuration
- **Domain:** admin.kowope.xyz
- **Config File:** `/etc/nginx/sites-enabled/admin.kowope.xyz.conf`
- **Static Files:** `/var/www/mottainai-dashboard/dist/public`
- **API Proxy:** `http://localhost:3005`

---

## Known Issues (Non-Critical)

### 1. Missing OAUTH_SERVER_URL
**Warning in logs:**
```
[OAuth] ERROR: OAUTH_SERVER_URL is not configured!
```

**Impact:** OAuth authentication may not work for admin dashboard  
**Priority:** Low (if admin dashboard uses different auth)  
**Fix:** Add `OAUTH_SERVER_URL` environment variable to PM2 config

### 2. Duplicate Schema Indexes
**Warnings in logs:**
```
[MONGOOSE] Warning: Duplicate schema index on {"companyId":1} found
[MONGOOSE] Warning: Duplicate schema index on {"username":1} found
[MONGOOSE] Warning: Duplicate schema index on {"customerId":1} found
```

**Impact:** None (just warnings)  
**Priority:** Low  
**Fix:** Clean up duplicate index definitions in Mongoose schemas

---

## Maintenance

### Start Dashboard Backend
```bash
cd /var/www/mottainai-dashboard
PORT=3005 pm2 start dist/index.js --name mottainai-dashboard
pm2 save
```

### Stop Dashboard Backend
```bash
pm2 stop mottainai-dashboard
```

### Restart Dashboard Backend
```bash
pm2 restart mottainai-dashboard
```

### View Logs
```bash
pm2 logs mottainai-dashboard
pm2 logs mottainai-dashboard --lines 100
```

### Check Status
```bash
pm2 status
netstat -tlnp | grep 3005
curl http://localhost:3005/health
```

---

## Prevention

To prevent this issue in the future:

1. **Add to PM2 startup:**
   ```bash
   pm2 startup
   pm2 save
   ```

2. **Monitor both backends:**
   - Mobile backend (port 3003)
   - Admin dashboard backend (port 3005)

3. **Set up health checks:**
   - Check both ports are listening
   - Check PM2 processes are running
   - Alert if either backend goes down

4. **Document dependencies:**
   - Mobile app → port 3003
   - Admin dashboard → port 3005
   - Both required for full system operation

---

## Related Issues

### Previous Issue: Zoho Books Integration
**Date:** November 28, 2025  
**Status:** ✅ Fixed  
**Summary:** OAuth credentials were incorrect, causing invoice creation to fail  
**Fix:** Updated OAuth app and fixed environment variable caching  
**Documentation:** See `ZOHO_INTEGRATION_SUCCESS.md`

---

## Files Modified

**None** - Only PM2 process management changes

---

## Action Items

### Immediate
- [x] Start admin dashboard backend on port 3005
- [x] Verify lots API is working
- [x] Save PM2 configuration
- [x] Document fix

### Short Term
- [ ] Add OAUTH_SERVER_URL environment variable
- [ ] Fix duplicate schema index warnings
- [ ] Set up PM2 startup on boot
- [ ] Add health check monitoring

### Long Term
- [ ] Consolidate backends (if possible)
- [ ] Add automated health checks
- [ ] Set up alerting for backend failures
- [ ] Document system architecture

---

## Summary

The 502 Bad Gateway error was caused by the admin dashboard backend not running on port 3005. Starting the backend with PM2 resolved the issue immediately. The mobile app can now load operational lots successfully.

**Total Downtime:** Unknown (backend was down before investigation)  
**Time to Fix:** ~10 minutes  
**Systems Affected:** Admin dashboard API, mobile app lots loading  
**Systems Not Affected:** Mobile app backend, Zoho integration, database

---

**Prepared by:** Manus AI Agent  
**Verified by:** API testing + mobile app screenshot  
**Status:** ✅ RESOLVED
