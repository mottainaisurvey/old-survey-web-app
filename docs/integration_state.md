# Mottainai Waste Management - Integration State

**Last Updated:** November 28, 2025  
**System Status:** ✅ **FULLY OPERATIONAL**  
**Server:** 172.232.24.180 (upwork.kowope.xyz)

---

## Table of Contents

1. [System Overview](#system-overview)
2. [Integration Status](#integration-status)
3. [Recent Changes](#recent-changes)
4. [Configuration Details](#configuration-details)
5. [Monitoring & Maintenance](#monitoring--maintenance)
6. [Known Issues](#known-issues)
7. [Future Enhancements](#future-enhancements)

---

## System Overview

### Architecture
```
Mobile App (Flutter) → Backend (Express/Node.js) → MongoDB
                    ↓
                AWS S3 (Photos)
                    ↓
                Zoho Books (Invoicing)
                    ↓
                SMS/Email Notifications
```

### Core Components
- **Backend:** Express.js 4.x, Node.js 18.x
- **Database:** MongoDB (arcgis database)
- **Process Manager:** PM2
- **Storage:** AWS S3 (50MB photo uploads)
- **Invoicing:** Zoho Books API
- **Notifications:** SMS + Email

---

## Integration Status

### ✅ Mobile App Integration
**Status:** OPERATIONAL  
**Last Verified:** November 28, 2025

- **Pickup Submission:** Working (26,437+ records in database)
- **Photo Uploads:** Working (50MB max, S3 storage)
- **Form Validation:** Working
- **Data Sync:** Real-time sync operational

**Endpoints:**
- `POST /forms/submit` - Submit pickup form
- `GET /forms` - Retrieve forms
- `POST /files` - Upload photos

---

### ✅ Database Integration
**Status:** OPERATIONAL  
**Database:** MongoDB (arcgis)

**Collections:**
- `pickups` - 26,437+ pickup records
- `users` - User accounts
- `companies` - Company/building records
- `forms` - Form templates
- `zohotokens` - Zoho OAuth tokens
- `files` - File metadata

**Connection String:** Configured in `.env`

---

### ✅ AWS S3 Integration
**Status:** OPERATIONAL  
**Bucket:** mottainai-photos  
**Region:** eu-west-1

**Configuration:**
```
AWS_ACCESS_KEY_ID: AWS_ACCESS_KEY_ID_REDACTED
AWS_SECRET_ACCESS_KEY: [Configured in .env]
AWS_REGION: eu-west-1
AWS_BUCKET_NAME: mottainai-photos
```

**Features:**
- Photo uploads (max 50MB per file)
- Automatic file naming with timestamps
- Public read access for uploaded files
- Secure credential management

---

### ✅ Zoho Books Integration
**Status:** OPERATIONAL  
**Last Fixed:** November 28, 2025  
**OAuth App:** "Upwork" (Active)

#### OAuth Configuration
```
Client ID: 1000.777ALMBZC841BBH2OUYJ9HU4J66VVK
Client Secret: 7ec783f8c19aff7e75e860d5baf233dcca846afe13
Redirect URI: https://upwork.kowope.xyz/oauth
Organization ID: 854644244
Base URL: https://www.zohoapis.com/books/v3
```

#### Current Token Status
```json
{
  "token_id": "692a0d814be71dfd919a58db",
  "status": "VALID",
  "created_at": "2025-11-28T21:00:49.817Z",
  "expires_at": "2025-11-28T22:00:49.817Z",
  "token_type": "Bearer",
  "organization_id": "854644244"
}
```

#### Features
- ✅ Automatic customer creation/lookup
- ✅ Invoice generation for pickups
- ✅ Customer labeling (R1, R2, B1, B2, etc.)
- ✅ Line items based on waste types
- ✅ Automatic token refresh
- ✅ Proactive token monitoring

#### Endpoints
- `GET /zoho/authorize` - Start OAuth flow
- `GET /oauth` - OAuth callback (redirects to /zoho/callback)
- `GET /zoho/callback` - Token exchange
- `GET /zoho/status` - Check token status

#### Automatic Token Management
**Cron Jobs:**
```bash
# Daily token refresh at 2 AM
0 2 * * * cd /var/www/upwork.kowope.xyz && /usr/bin/node zoho-token-refresh.mjs

# Token health monitoring every 6 hours
0 */6 * * * cd /var/www/upwork.kowope.xyz && /usr/bin/node zoho-token-monitor.mjs
```

**Logs:**
- `/var/log/zoho-refresh.log` - Token refresh logs
- `/var/log/zoho-monitor.log` - Health monitoring logs

---

### ✅ Notification System
**Status:** OPERATIONAL

**SMS Notifications:**
- Provider: [SMS provider configured in code]
- Use Case: Polygon pickup notifications
- Trigger: After invoice creation

**Email Notifications:**
- Provider: [Email provider configured in code]
- Use Case: Pickup confirmations, invoice notifications
- Trigger: After invoice creation

---

### ✅ Pricing System
**Status:** OPERATIONAL  
**Tiers:** 9 pricing tiers

**Calculation Logic:**
- Based on waste type and quantity
- Automatic tier selection
- Includes VAT calculation
- Paystack integration for payments

**Paystack Configuration:**
```
PAYSTACK_SECRET_KEY: PAYSTACK_SECRET_KEY_REDACTED
```

---

## Recent Changes

### November 28, 2025 - Zoho Books Integration Fix

**Problem:** OAuth credentials were incorrect, causing all Zoho API calls to fail.

**Root Cause:**
1. Backend was using wrong OAuth app ("Self Client" with no redirect URIs)
2. PM2 was caching old environment variables
3. ES6 module imports were reading env vars at load time (before runtime overrides)
4. Missing `/oauth` callback route

**Solution Implemented:**

1. **Updated OAuth Credentials**
   - Switched to "Upwork" OAuth app
   - Updated Client ID, Secret, and Redirect URI
   - Configured redirect URIs in Zoho API Console

2. **Fixed Environment Variable Loading**
   - Modified `server.js` to force correct env vars at startup
   - Updated `zohoAuth.js` to read env vars dynamically (inside route handlers)
   - Ensured PM2 uses latest values

3. **Added OAuth Callback Route**
   - Created `oauthRedirect.js` to handle `/oauth` callback
   - Registered route in `route.js`
   - Redirects to `/zoho/callback` for token exchange

**Files Modified:**
- `/var/www/upwork.kowope.xyz/server.js`
- `/var/www/upwork.kowope.xyz/src/Routes/V1/zohoAuth.js`
- `/var/www/upwork.kowope.xyz/src/Routes/V1/oauthRedirect.js` (new)
- `/var/www/upwork.kowope.xyz/src/Routes/V1/route.js`
- `/var/www/upwork.kowope.xyz/.env`

**Backups Created:**
- `server.js.backup.force_20251128_205412`
- `server.js.backup.top_20251128_205506`
- `.env.backup.20251128_204727`

**Verification:**
- ✅ Authorization URL shows correct Client ID
- ✅ OAuth callback working
- ✅ Token saved to database
- ✅ Token status endpoint returns valid token
- ✅ Automatic refresh system active

---

## Configuration Details

### Environment Variables
**Location:** `/var/www/upwork.kowope.xyz/.env`

**Critical Variables:**
```bash
# Database
DATABASE_URL=[MongoDB connection string]

# AWS S3
AWS_ACCESS_KEY_ID=AWS_ACCESS_KEY_ID_REDACTED
AWS_SECRET_ACCESS_KEY=[Secret]
AWS_REGION=eu-west-1
AWS_BUCKET_NAME=mottainai-photos

# Zoho Books
ZOHO_CLIENT_ID=1000.777ALMBZC841BBH2OUYJ9HU4J66VVK
ZOHO_CLIENT_SECRET=7ec783f8c19aff7e75e860d5baf233dcca846afe13
ZOHO_ORGANIZATION_ID=854644244
ZOHO_REDIRECT_URI=https://upwork.kowope.xyz/oauth
ZOHO_BASE_URL=https://www.zohoapis.com/books/v3

# Paystack
PAYSTACK_SECRET_KEY=PAYSTACK_SECRET_KEY_REDACTED
```

### PM2 Configuration
**Process Name:** mottainai-backend  
**Script:** server.js  
**Working Directory:** /var/www/upwork.kowope.xyz  
**Node Version:** 18.13.0

**Management Commands:**
```bash
pm2 status                    # Check status
pm2 logs mottainai-backend    # View logs
pm2 restart mottainai-backend # Restart
pm2 save                      # Save configuration
```

---

## Monitoring & Maintenance

### Health Checks

**Backend Health:**
```bash
curl https://upwork.kowope.xyz/health
```

**Zoho Token Status:**
```bash
curl https://upwork.kowope.xyz/zoho/status
```

**Database Connection:**
```bash
mongo arcgis --eval "db.pickups.count()"
```

### Log Locations

**PM2 Logs:**
- `/root/.pm2/logs/mottainai-backend-out.log`
- `/root/.pm2/logs/mottainai-backend-error.log`

**Zoho Integration Logs:**
- `/var/log/zoho-refresh.log`
- `/var/log/zoho-monitor.log`

**View Logs:**
```bash
pm2 logs mottainai-backend --lines 100
tail -f /var/log/zoho-refresh.log
tail -f /var/log/zoho-monitor.log
```

### Backup Strategy

**Database Backups:**
- Manual backups via MongoDB dump
- Recommended: Daily automated backups

**Code Backups:**
- Git repository (if configured)
- Manual backups before major changes
- PM2 maintains process state

**Configuration Backups:**
- `.env` backups created before modifications
- Server.js backups with timestamps

---

## Known Issues

### None Currently

All major issues have been resolved as of November 28, 2025.

**Previously Resolved:**
- ❌ Zoho OAuth credentials incorrect → ✅ Fixed
- ❌ PM2 environment variable caching → ✅ Fixed
- ❌ Missing /oauth callback route → ✅ Fixed
- ❌ Token not refreshing automatically → ✅ Fixed

---

## Future Enhancements

### Planned Improvements

1. **Enhanced Monitoring**
   - Real-time dashboard for system health
   - Automatic alerting for failures
   - Performance metrics tracking

2. **Database Optimization**
   - Indexing for faster queries
   - Automated backups
   - Data archival strategy

3. **API Rate Limiting**
   - Implement rate limiting for public endpoints
   - DDoS protection
   - API key management

4. **Documentation**
   - API documentation (Swagger/OpenAPI)
   - Developer onboarding guide
   - Deployment automation

5. **Testing**
   - Unit tests for critical functions
   - Integration tests for API endpoints
   - Load testing for scalability

6. **Security**
   - Regular security audits
   - Dependency updates
   - SSL certificate management

---

## Quick Reference

### Re-authorize Zoho (if token lost)
```bash
# Visit in browser
https://upwork.kowope.xyz/zoho/authorize

# Verify token saved
curl https://upwork.kowope.xyz/zoho/status
```

### Restart Backend
```bash
ssh root@172.232.24.180
pm2 restart mottainai-backend
```

### Check Recent Pickups
```bash
mongo arcgis --eval "db.pickups.find().sort({_id:-1}).limit(5).pretty()"
```

### View Zoho Token
```bash
mongo arcgis --eval "db.zohotokens.find().sort({createdAt:-1}).limit(1).pretty()"
```

---

## Contact & Support

**System Administrator:** [Your contact information]  
**Emergency Contact:** [Emergency contact]  
**Documentation:** This file + ZOHO_INTEGRATION_SUCCESS.md

**For Issues:**
1. Check PM2 logs: `pm2 logs mottainai-backend`
2. Check token status: `curl https://upwork.kowope.xyz/zoho/status`
3. Review this document for troubleshooting
4. Contact system administrator if unresolved

---

## Appendix

### Deprecated OAuth App (DO NOT USE)

**"Self Client" OAuth App:**
- Client ID: 1000.5ID88NTRSOGZNY5UD9EVARPHMJYSXI
- Status: DEPRECATED
- Issue: No redirect URIs configured
- Replaced by: "Upwork" OAuth app

### System Requirements

**Server:**
- Ubuntu/Debian Linux
- Node.js 18.x or higher
- MongoDB 4.x or higher
- PM2 process manager
- Nginx (reverse proxy)

**Network:**
- HTTPS enabled
- Port 3003 (backend)
- Port 80/443 (Nginx)

**Dependencies:**
- See package.json for full list
- Critical: express, mongoose, axios, aws-sdk, bcrypt

---

**Document Version:** 1.0  
**Status:** CURRENT  
**Next Review:** December 28, 2025
