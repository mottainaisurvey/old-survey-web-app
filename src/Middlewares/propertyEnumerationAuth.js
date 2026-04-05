/**
 * Property Enumeration Authentication Middleware
 * 
 * Provides authentication and company-level data isolation for Property Enumeration APIs.
 * Reuses existing JWT authentication and adds company context.
 */

import { verifyToken, checkAndRefreshToken } from "../utils/jwtToken.js";
import User from "../Models/user.js";
import Company from "../Models/company.js";

// Shared token blacklist — populated by POST /mobile/users/logout
// Imported lazily to avoid circular dependency at module load time.
let _tokenBlacklist = null;
async function getTokenBlacklist() {
  if (!_tokenBlacklist) {
    try {
      const mod = await import('../Routes/V1/users.js');
      _tokenBlacklist = mod.tokenBlacklist;
    } catch (e) {
      console.warn('[PropertyEnumAuth] Could not load token blacklist:', e.message);
      _tokenBlacklist = new Set(); // fallback: empty set (no tokens blacklisted)
    }
  }
  return _tokenBlacklist;
}

/**
 * Authenticate user and inject company context
 * 
 * This middleware:
 * 1. Verifies JWT token
 * 2. Loads user from database
 * 3. Loads user's company
 * 4. Injects user and company into req object
 * 5. Enforces role-based access control
 */
const authenticatePropertyEnumeration = (...allowedRoles) => {
  // Flatten: support both propertyEnumerationAuth('admin') and propertyEnumerationAuth(['admin','superadmin'])
  allowedRoles = allowedRoles.flat();
  return async (req, res, next) => {
    try {
      console.log('[PropertyEnumAuth] Checking authentication for:', req.path);
      
      const authHeader = req.headers.authorization;
      
      if (!authHeader) {
        console.log('[PropertyEnumAuth] No authorization header');
        return res.status(401).json({ 
          success: false,
          error: 'Unauthorized: No token provided' 
        });
      }

      // Check if token has been blacklisted (logged out)
      const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;
      const blacklist = await getTokenBlacklist();
      if (blacklist.has(rawToken)) {
        console.log('[PropertyEnumAuth] Token is blacklisted (logged out)');
        return res.status(401).json({
          success: false,
          error: 'Unauthorized: Token has been invalidated. Please log in again.'
        });
      }
      
      // Check if token needs refresh
      const refreshCheck = checkAndRefreshToken(authHeader);
      
      if (refreshCheck.reason === 'invalid_token') {
        console.log('[PropertyEnumAuth] Token verification failed');
        return res.status(401).json({ 
          success: false,
          error: 'Unauthorized: Invalid token' 
        });
      }
      
      if (refreshCheck.reason === 'max_session_exceeded') {
        console.log('[PropertyEnumAuth] Maximum session duration exceeded');
        return res.status(401).json({ 
          success: false,
          error: 'Session expired',
          reason: 'max_session_exceeded',
          message: 'Please log in again for security reasons'
        });
      }
      
      // If token needs refresh, send new token in response header
      if (refreshCheck.needsRefresh) {
        console.log('[PropertyEnumAuth] Issuing token refresh');
        res.setHeader('X-New-Token', refreshCheck.newToken);
        res.setHeader('X-Token-Refreshed', 'true');
      }
      
      const tokenUser = refreshCheck.user;
      
      // Load full user from database
      // Handle both id (mottainai-backend tokens) and userId (mottainai-dashboard mobile tokens)
      const userId = tokenUser.id || tokenUser.userId;
      const user = await User.findById(userId).lean();
      
      if (!user) {
        console.log('[PropertyEnumAuth] User not found in database:', userId);
        return res.status(401).json({ 
          success: false,
          error: 'Unauthorized: User not found' 
        });
      }
      
      // Check if user has required role
      if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
        console.log('[PropertyEnumAuth] User role not authorized:', user.role);
        return res.status(403).json({ 
          success: false,
          error: 'Forbidden: Insufficient permissions',
          requiredRoles: allowedRoles,
          userRole: user.role
        });
      }
      
      // Load user's company
      // Admin/superadmin users may not have a company — allow them through without one
      let company = null;
      const isAdminRole = user.role === 'admin' || user.role === 'superadmin';
      const mongoose = await import('mongoose');
      if (user.companyId) {
        if (mongoose.default.Types.ObjectId.isValid(user.companyId)) {
          company = await Company.findOne({ $or: [{ _id: user.companyId }, { companyId: user.companyId }] }).lean();
        } else {
          company = await Company.findOne({ companyId: user.companyId }).lean();
        }
      }
      
      if (!company && !isAdminRole) {
        console.log('[PropertyEnumAuth] Company not found:', user.companyId);
        return res.status(403).json({ 
          success: false,
          error: 'Forbidden: Company not found' 
        });
      }
      // For admin with no company, set a null placeholder so downstream code can check
      if (!company && isAdminRole) {
        company = { companyId: null, companyName: 'Admin', operationalLots: [], lots: [] };
      }
      
      // Inject user and company into request
      req.user = user;
      req.company = company;
      req.companyId = company.companyId; // Use string companyId, not ObjectId
      
      console.log('[PropertyEnumAuth] Authentication successful');
      console.log('  User:', user.fullName, '(', user.email, ')');
      console.log('  Company:', company.name, '(', company.code, ')');
      console.log('  Role:', user.role);
      
      next();
      
    } catch (error) {
      console.error('[PropertyEnumAuth] Authentication error:', error);
      return res.status(500).json({ 
        success: false,
        error: 'Internal server error during authentication' 
      });
    }
  };
};

/**
 * Validate that user has access to specific lot
 */
const validateLotAccess = (req, res, next) => {
  const { lotCode } = req.body || req.query || req.params;
  
  if (!lotCode) {
    return next(); // No lot code to validate
  }
  
  const userLots = req.user.assignedLots || [];
  const companyLots = req.company.lots || [];
  
  // Check if user has access to this lot
  const hasAccess = userLots.includes(lotCode) || companyLots.includes(lotCode);
  
  if (!hasAccess) {
    console.log('[LotAccess] User does not have access to lot:', lotCode);
    return res.status(403).json({ 
      success: false,
      error: 'Forbidden: You do not have access to this lot',
      lotCode,
      assignedLots: userLots
    });
  }
  
  console.log('[LotAccess] Lot access validated:', lotCode);
  next();
};

/**
 * Ensure company isolation in query
 * 
 * This helper automatically adds companyId filter to MongoDB queries
 * to prevent cross-company data leakage.
 */
const addCompanyFilter = (req, baseQuery = {}) => {
  return {
    ...baseQuery,
    companyId: req.companyId
  };
};

/**
 * Validate that a resource belongs to user's company
 */
const validateCompanyOwnership = async (Model, resourceId, companyId, idField = '_id') => {
  const query = { companyId };
  query[idField] = resourceId;
  
  const resource = await Model.findOne(query).lean();
  
  if (!resource) {
    throw new Error('Resource not found or access denied');
  }
  
  return resource;
};

/**
 * Format error response
 */
const formatError = (message, details = null) => {
  const response = {
    success: false,
    error: message
  };
  
  if (details) {
    response.details = details;
  }
  
  return response;
};

/**
 * Format success response
 */
const formatSuccess = (data, message = null) => {
  const response = {
    success: true,
    data
  };
  
  if (message) {
    response.message = message;
  }
  
  return response;
};

export {
  authenticatePropertyEnumeration,
  validateLotAccess,
  addCompanyFilter,
  validateCompanyOwnership,
  formatError,
  formatSuccess
};
