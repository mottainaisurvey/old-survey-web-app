# GitHub Sync Instructions for Connector Agent

**Date:** November 28, 2025  
**Release:** v1.1.0 - Zoho Books Integration Fix

---

## 📋 Files to Push to GitHub

### Modified Files (MUST PUSH)

1. **`server.js`**
   - Added forced environment variable overrides at the top
   - Ensures correct Zoho credentials before module imports
   - Location: `/var/www/upwork.kowope.xyz/server.js`

2. **`src/Routes/V1/zohoAuth.js`**
   - Changed to dynamic environment variable reading
   - Reads process.env inside route handlers
   - Location: `/var/www/upwork.kowope.xyz/src/Routes/V1/zohoAuth.js`

3. **`src/Routes/V1/route.js`**
   - Added /oauth route registration
   - Imported oauthRedirect module
   - Location: `/var/www/upwork.kowope.xyz/src/Routes/V1/route.js`

### New Files (MUST PUSH)

4. **`src/Routes/V1/oauthRedirect.js`** ⭐ NEW
   - OAuth callback handler for /oauth endpoint
   - Redirects to /zoho/callback
   - Location: `/var/www/upwork.kowope.xyz/src/Routes/V1/oauthRedirect.js`

5. **`docs/integration_state.md`** ⭐ NEW
   - Comprehensive system integration status
   - Location: `/var/www/upwork.kowope.xyz/docs/integration_state.md`

6. **`docs/ZOHO_INTEGRATION_SUCCESS.md`** ⭐ NEW
   - Detailed fix report and verification
   - Location: `/var/www/upwork.kowope.xyz/docs/ZOHO_INTEGRATION_SUCCESS.md`

7. **`docs/ZOHO_QUICK_REFERENCE.txt`** ⭐ NEW
   - Quick reference card for maintenance
   - Location: `/var/www/upwork.kowope.xyz/docs/ZOHO_QUICK_REFERENCE.txt`

8. **`CHANGELOG.md`** ⭐ NEW
   - Complete changelog for v1.1.0
   - Location: `/var/www/upwork.kowope.xyz/CHANGELOG.md`

9. **`.env.example`** ⭐ NEW
   - Environment variables template (no secrets)
   - Location: `/var/www/upwork.kowope.xyz/.env.example`

### Files to EXCLUDE (DO NOT PUSH)

❌ **`.env`** - Contains actual secrets (must stay in .gitignore)  
❌ **`.env.backup.*`** - Backup files with secrets  
❌ **`server.js.backup.*`** - Temporary backup files  
❌ **`node_modules/`** - Dependencies (should be in .gitignore)  
❌ **`.pm2/`** - PM2 runtime files

---

## 🔄 Git Commands

### Step 1: Navigate to Repository
```bash
cd /var/www/upwork.kowope.xyz
```

### Step 2: Check Current Status
```bash
git status
```

### Step 3: Add Modified Files
```bash
git add server.js
git add src/Routes/V1/zohoAuth.js
git add src/Routes/V1/route.js
```

### Step 4: Add New Files
```bash
git add src/Routes/V1/oauthRedirect.js
git add docs/integration_state.md
git add docs/ZOHO_INTEGRATION_SUCCESS.md
git add docs/ZOHO_QUICK_REFERENCE.txt
git add CHANGELOG.md
git add .env.example
```

### Step 5: Verify Staged Files
```bash
git status
```

**Expected output:**
```
Changes to be committed:
  modified:   server.js
  modified:   src/Routes/V1/zohoAuth.js
  modified:   src/Routes/V1/route.js
  new file:   src/Routes/V1/oauthRedirect.js
  new file:   docs/integration_state.md
  new file:   docs/ZOHO_INTEGRATION_SUCCESS.md
  new file:   docs/ZOHO_QUICK_REFERENCE.txt
  new file:   CHANGELOG.md
  new file:   .env.example
```

### Step 6: Commit Changes
```bash
git commit -m "fix: Restore Zoho Books integration with correct OAuth credentials

- Updated OAuth configuration to use 'Upwork' app
- Added /oauth callback route handler
- Modified zohoAuth.js for dynamic env variable reading
- Added forced env vars in server.js to bypass PM2 cache
- Created comprehensive documentation
- Added .env.example template

Fixes: Zoho Books integration not working due to incorrect OAuth app
Breaking Changes: None
Tested: Manual verification + production testing

See CHANGELOG.md for complete details."
```

### Step 7: Push to Remote
```bash
git push origin main
```

**Or if using a different branch:**
```bash
git push origin <branch-name>
```

---

## ✅ Verification Checklist

Before pushing, verify:

- [ ] All modified files are staged
- [ ] All new files are staged
- [ ] `.env` is NOT staged (check with `git status`)
- [ ] Backup files are NOT staged
- [ ] Commit message is descriptive
- [ ] CHANGELOG.md is included
- [ ] .env.example is included (without secrets)

---

## 🔍 Post-Push Verification

After pushing to GitHub:

1. **Check GitHub Repository**
   - Verify all files are visible
   - Check commit message is correct
   - Ensure .env is NOT in the repository

2. **Verify .gitignore**
   - Ensure `.env` is in .gitignore
   - Ensure backup files are ignored
   - Add if missing:
     ```
     .env
     .env.backup.*
     *.backup.*
     node_modules/
     .pm2/
     ```

3. **Test Clone**
   - Clone repository to a test location
   - Verify all necessary files are present
   - Verify .env is NOT present
   - Verify .env.example IS present

---

## 📝 Commit Message Template

If you need to customize the commit message, use this template:

```
fix: Restore Zoho Books integration with correct OAuth credentials

Changes:
- Updated OAuth configuration to use 'Upwork' app (Client ID: 1000.777ALMBZC841BBH2OUYJ9HU4J66VVK)
- Added /oauth callback route handler (oauthRedirect.js)
- Modified zohoAuth.js for dynamic environment variable reading
- Added forced env vars in server.js to bypass PM2 cache
- Created comprehensive documentation in docs/ directory
- Added .env.example template for deployment

Technical Details:
- Fixed PM2 environment variable caching issue
- Fixed ES6 module import hoisting issue
- Added missing /oauth route registration

Testing:
- Manual OAuth flow verification
- Token saved to database successfully
- Automatic refresh system verified
- Production tested and working

Documentation:
- integration_state.md - System integration status
- ZOHO_INTEGRATION_SUCCESS.md - Detailed fix report
- ZOHO_QUICK_REFERENCE.txt - Quick reference card
- CHANGELOG.md - Complete changelog

Fixes: #[issue-number] (if applicable)
Breaking Changes: None
Deployment: No downtime required

See CHANGELOG.md for complete details.
```

---

## 🚨 Important Notes

### Security
- **NEVER commit .env file** - Contains production secrets
- **Always use .env.example** - Template without secrets
- **Review staged files** - Before committing

### Coordination
- **Notify mobile app team** - After push is complete
- **Update project documentation** - Link to GitHub commit
- **Announce in team chat** - Share changelog

### Rollback
If issues occur after push:
```bash
git revert HEAD
git push origin main
```

Then restore from backups on server:
```bash
cp server.js.backup.top_20251128_205506 server.js
pm2 restart mottainai-backend
```

---

## 📞 Contact

If you encounter issues during sync:
1. Check git status and logs
2. Review this document
3. Contact system administrator
4. Do NOT force push unless absolutely necessary

---

## 📊 Summary

**Total Files to Push:** 9  
**Modified Files:** 3  
**New Files:** 6  
**Files to Exclude:** .env and backups  
**Breaking Changes:** None  
**Downtime Required:** None

---

**Prepared by:** Manus AI Agent  
**Date:** November 28, 2025  
**Version:** 1.0
