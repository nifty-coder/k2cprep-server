const { makeDbErrorResponse } = require('./dbHelpers');

// Builds a route wrapper for one service: answers 503 when the database is not configured,
// hands the database to the handler and turns database errors into the usual responses.
const makeWithDb = ({ label, getDb, DbTimeoutError }) => {
    const dbErrorResponse = makeDbErrorResponse(label, DbTimeoutError);
    return (handler, action) => async (req, res) => {
        const db = getDb();
        if (!db) return res.status(503).json({ status: "error", message: `${label} service is not configured` });
        try {
            await handler(req, res, db);
        } catch (error) {
            dbErrorResponse(res, error, action);
        }
    };
};

module.exports = { makeWithDb };
