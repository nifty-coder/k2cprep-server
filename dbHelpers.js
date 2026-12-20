const DB_TIMEOUT_MS = 10000;

class DbTimeoutError extends Error { }

const withTimeout = (promise, ms = DB_TIMEOUT_MS) => {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new DbTimeoutError('Database timeout')), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

// Builds a (res, error, action) => response function. Read-like actions are 'list' and 'auth'.
const makeDbErrorResponse = (label, TimeoutError = DbTimeoutError) => (res, error, action) => {
    if (error instanceof TimeoutError) {
        console.error(`${label} ${action}: database timed out`);
        return res.status(503).json({
            status: "error",
            message: action === 'list' || action === 'auth'
                ? "The database did not respond in time. Please try again."
                : "The database did not respond in time. Your change may still be applied later, so check before retrying."
        });
    }
    console.error(`${label} ${action} failed:`, error && error.code ? error.code : 'unknown error');
    return res.status(503).json({ status: "error", message: `${label} service is temporarily unavailable` });
};

module.exports = { DbTimeoutError, withTimeout, makeDbErrorResponse, DB_TIMEOUT_MS };
