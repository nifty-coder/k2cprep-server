const express = require('express');
const { makeWithDb } = require('../lib/withDb');
const { bodyErrorHandler } = require('../middleware/errorHandler');
const { RATE, clientAddress, createLimiter } = require('../middleware/rateLimit');
const { isBot, parseEvent } = require('../validation/metricsValidation');
const { buildReport } = require('../services/metricsReport');
const {
    createMetricsRecorder, DAILY_PATH, LABELS_PATH, ERRORS_PATH, RETENTION_DAYS, MAX_ERRORS
} = require('../services/metricsRecorder');

const EVENT_BODY_LIMIT = '2kb';
const RANGES = [7, 30, 90];

// The returned router also has `recordEvent(type)` for events the server counts itself.
const createMetricsRouter = ({ getDb, requireAdmin, withTimeout, DbTimeoutError, now = () => new Date() }) => {
    const router = express.Router();
    const parseJson = express.json({ limit: EVENT_BODY_LIMIT });
    const allow = createLimiter(now);
    const withDb = makeWithDb({ label: 'Metrics', getDb, DbTimeoutError });
    const { read, tryStore, recordEvent } = createMetricsRecorder({ getDb, withTimeout, DbTimeoutError, now });

    router.recordEvent = recordEvent;

    router.post('/metrics/event', parseJson, async (req, res) => {
        const parsed = parseEvent(req.body);
        if (!parsed) return res.status(400).json({ status: "error", message: "Invalid event" });
        if (!parsed.ignore && !isBot(req.headers['user-agent']) && allow(clientAddress(req), parsed.event.type)) {
            await tryStore(parsed.event);
        }
        res.status(204).end();
    });

    router.get('/admin/metrics', requireAdmin, withDb(async (req, res, db) => {
        const days = req.query.days === undefined ? 30 : Number(req.query.days);
        if (!RANGES.includes(days)) return res.status(400).json({ status: "error", message: "days must be 7, 30 or 90" });
        const [daily, labels, errors] = await Promise.all([read(db, DAILY_PATH), read(db, LABELS_PATH), read(db, ERRORS_PATH)]);
        res.status(200).json({ status: "success", data: buildReport({ days, today: now(), daily, labels, errors }) });
    }, 'list'));

    router.delete('/admin/metrics/errors', requireAdmin, withDb(async (req, res, db) => {
        await withTimeout(db.ref(ERRORS_PATH).set(null));
        res.status(204).end();
    }, 'delete'));

    router.use(bodyErrorHandler);

    return router;
};

module.exports = { createMetricsRouter, EVENT_BODY_LIMIT, RETENTION_DAYS, MAX_ERRORS, RATE };
