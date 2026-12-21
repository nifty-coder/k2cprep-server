const { getFirebase, isConfigured } = require('../config/firebase');
const { getAdminEmails } = require('../config/env');
const { DbTimeoutError, withTimeout, makeDbErrorResponse } = require('../lib/dbHelpers');

const dbErrorResponse = makeDbErrorResponse('Testimonials');

// Lets a request through only with a verified Firebase ID token for an address in ADMIN_EMAILS.
const requireAdmin = async (req, res, next) => {
    if (!isConfigured()) return res.status(503).json({ status: "error", message: "Testimonials service is not configured" });

    const header = req.headers.authorization || '';
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (!match) {
        return res.status(401).json({ status: "error", message: "Missing authorization token" });
    }

    let decoded;
    try {
        decoded = await withTimeout(getFirebase().auth.verifyIdToken(match[1]));
    } catch (error) {
        if (error instanceof DbTimeoutError) return dbErrorResponse(res, error, 'auth');
        return res.status(401).json({ status: "error", message: "Invalid or expired token" });
    }

    const email = typeof decoded.email === 'string' ? decoded.email.toLowerCase() : '';

    if (decoded.email_verified !== true || !email || !getAdminEmails().includes(email)) {
        return res.status(403).json({ status: "error", message: "Not authorized" });
    }

    req.adminEmail = email;
    next();
};

module.exports = { requireAdmin };
