import fs from 'fs';
import path from 'path';

const LOG_DIR = path.join(process.cwd(), 'logs');
const ERROR_LOG = path.join(LOG_DIR, 'error.log');
const ACCESS_LOG = path.join(LOG_DIR, 'access.log');
const WEBHOOK_LOG = path.join(LOG_DIR, 'webhook.log');

// Ensure logs directory exists
if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
}

/**
 * Log levels
 */
export const LogLevel = {
    ERROR: 'ERROR',
    WARN: 'WARN',
    INFO: 'INFO',
    DEBUG: 'DEBUG'
};

/**
 * Format log entry
 */
const formatLogEntry = (level, message, meta = {}) => {
    const timestamp = new Date().toISOString();
    const metaString = Object.keys(meta).length > 0 ? JSON.stringify(meta) : '';
    return `[${timestamp}] [${level}] ${message} ${metaString}\n`;
};

/**
 * Write to log file
 */
const writeToLog = (filePath, entry) => {
    try {
        fs.appendFileSync(filePath, entry);
    } catch (error) {
        console.error('Failed to write to log file:', error);
    }
};

/**
 * Log error
 */
export const logError = (message, error, meta = {}) => {
    const errorMeta = {
        ...meta,
        error: {
            message: error?.message,
            stack: error?.stack,
            code: error?.code,
            status: error?.status
        }
    };
    
    const entry = formatLogEntry(LogLevel.ERROR, message, errorMeta);
    writeToLog(ERROR_LOG, entry);
    console.error(entry);
};

/**
 * Log warning
 */
export const logWarning = (message, meta = {}) => {
    const entry = formatLogEntry(LogLevel.WARN, message, meta);
    writeToLog(ERROR_LOG, entry);
    console.warn(entry);
};

/**
 * Log info
 */
export const logInfo = (message, meta = {}) => {
    const entry = formatLogEntry(LogLevel.INFO, message, meta);
    writeToLog(ACCESS_LOG, entry);
    console.log(entry);
};

/**
 * Log debug (only in development)
 */
export const logDebug = (message, meta = {}) => {
    if (process.env.NODE_ENV === 'development') {
        const entry = formatLogEntry(LogLevel.DEBUG, message, meta);
        console.log(entry);
    }
};

/**
 * Log webhook event
 */
export const logWebhook = (provider, event, data) => {
    const entry = formatLogEntry(LogLevel.INFO, `Webhook: ${provider} - ${event}`, {
        provider,
        event,
        data
    });
    writeToLog(WEBHOOK_LOG, entry);
};

/**
 * Custom error classes
 */
export class AppError extends Error {
    constructor(message, statusCode = 500, isOperational = true) {
        super(message);
        this.statusCode = statusCode;
        this.isOperational = isOperational;
        this.timestamp = new Date().toISOString();
        Error.captureStackTrace(this, this.constructor);
    }
}

export class ValidationError extends AppError {
    constructor(message, fields = {}) {
        super(message, 400);
        this.fields = fields;
    }
}

export class AuthenticationError extends AppError {
    constructor(message = 'Authentication failed') {
        super(message, 401);
    }
}

export class AuthorizationError extends AppError {
    constructor(message = 'Access denied') {
        super(message, 403);
    }
}

export class NotFoundError extends AppError {
    constructor(message = 'Resource not found') {
        super(message, 404);
    }
}

export class ConflictError extends AppError {
    constructor(message = 'Resource conflict') {
        super(message, 409);
    }
}

export class IntegrationError extends AppError {
    constructor(provider, message) {
        super(`${provider} integration error: ${message}`, 502);
        this.provider = provider;
    }
}

/**
 * Express error handling middleware
 */
export const errorMiddleware = (err, req, res, next) => {
    // Log error
    logError('Request error', err, {
        method: req.method,
        url: req.url,
        ip: req.ip,
        userAgent: req.get('user-agent')
    });
    
    // Determine status code
    const statusCode = err.statusCode || 500;
    
    // Prepare error response
    const errorResponse = {
        success: false,
        error: {
            message: err.message || 'Internal server error',
            timestamp: err.timestamp || new Date().toISOString()
        }
    };
    
    // Add additional fields in development
    if (process.env.NODE_ENV === 'development') {
        errorResponse.error.stack = err.stack;
        errorResponse.error.details = err.fields || {};
    }
    
    // Add validation fields if present
    if (err instanceof ValidationError) {
        errorResponse.error.fields = err.fields;
    }
    
    // Send error response
    res.status(statusCode).json(errorResponse);
    
    // Send alert for critical errors
    if (!err.isOperational) {
        sendCriticalAlert(err, req);
    }
};

/**
 * Async handler wrapper to catch errors
 */
export const asyncHandler = (fn) => {
    return (req, res, next) => {
        Promise.resolve(fn(req, res, next)).catch(next);
    };
};

/**
 * Send critical error alert
 * TODO: Implement email/SMS/Slack notification
 */
const sendCriticalAlert = (error, req) => {
    const alert = {
        timestamp: new Date().toISOString(),
        message: error.message,
        stack: error.stack,
        url: req.url,
        method: req.method,
        ip: req.ip
    };
    
    console.error('CRITICAL ERROR:', alert);
    
    // TODO: Send email to admin
    // TODO: Send to monitoring service (Sentry, etc.)
};

/**
 * Monitor system health
 */
export const getSystemHealth = () => {
    const uptime = process.uptime();
    const memory = process.memoryUsage();
    
    return {
        status: 'healthy',
        uptime: {
            seconds: uptime,
            formatted: formatUptime(uptime)
        },
        memory: {
            rss: `${Math.round(memory.rss / 1024 / 1024)}MB`,
            heapTotal: `${Math.round(memory.heapTotal / 1024 / 1024)}MB`,
            heapUsed: `${Math.round(memory.heapUsed / 1024 / 1024)}MB`,
            external: `${Math.round(memory.external / 1024 / 1024)}MB`
        },
        timestamp: new Date().toISOString()
    };
};

/**
 * Format uptime in human-readable format
 */
const formatUptime = (seconds) => {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    
    const parts = [];
    if (days > 0) parts.push(`${days}d`);
    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0) parts.push(`${minutes}m`);
    if (secs > 0) parts.push(`${secs}s`);
    
    return parts.join(' ');
};

/**
 * Rotate log files
 */
export const rotateLogs = () => {
    const maxSize = 10 * 1024 * 1024; // 10MB
    const logFiles = [ERROR_LOG, ACCESS_LOG, WEBHOOK_LOG];
    
    logFiles.forEach(logFile => {
        try {
            if (fs.existsSync(logFile)) {
                const stats = fs.statSync(logFile);
                
                if (stats.size > maxSize) {
                    const timestamp = new Date().toISOString().replace(/:/g, '-');
                    const archivePath = `${logFile}.${timestamp}`;
                    
                    fs.renameSync(logFile, archivePath);
                    logInfo(`Rotated log file: ${logFile}`);
                }
            }
        } catch (error) {
            console.error(`Failed to rotate log file ${logFile}:`, error);
        }
    });
};
