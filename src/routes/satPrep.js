const express = require('express');
const { makeWithDb } = require('../lib/withDb');
const { nextStamp } = require('../lib/timestamps');
const { SAT_PREP_PATH } = require('../lib/dbPaths');
const { bodyErrorHandler } = require('../middleware/errorHandler');
const { isPlainObject } = require('../validation/programValidation');
const { validateSatPrep, normalizeSatPrep } = require('../validation/satPrepValidation');

const SAT_PREP_BODY_LIMIT = '1mb';

const createSatPrepRouter = ({ getDb, requireAdmin, withTimeout, DbTimeoutError, now = () => new Date() }) => {
    const router = express.Router();
    const parseJson = express.json({ limit: SAT_PREP_BODY_LIMIT });
    const withDb = makeWithDb({ label: 'SAT Prep', getDb, DbTimeoutError });

    const read = withDb(async (req, res, db) => {
        const snap = await withTimeout(db.ref(SAT_PREP_PATH).once('value'));
        res.status(200).json({ status: "success", data: normalizeSatPrep(snap.val()) });
    }, 'list');

    router.get('/sat-prep', read);
    router.get('/admin/sat-prep', requireAdmin, read);

    router.put('/sat-prep', requireAdmin, parseJson, withDb(async (req, res, db) => {
        const body = req.body;
        const { value, errors } = validateSatPrep(body);
        const sent = isPlainObject(body) ? body.updatedAt : undefined;
        if (sent !== undefined && sent !== null && typeof sent !== 'string') errors.updatedAt = 'Reload the page before saving';
        if (Object.keys(errors).length) {
            return res.status(400).json({ status: "error", message: "Validation failed", errors });
        }

        let outcome = null;
        const result = await withTimeout(db.ref(SAT_PREP_PATH).transaction((current) => {
            outcome = null;
            if (current === null) {
                // A null first run may just be an empty local cache: return null so the server forces a retry.
                if (sent) { outcome = { conflict: true }; return null; }
                const stamp = now().toISOString();
                outcome = { ok: true };
                return { ...value, createdAt: stamp, updatedAt: stamp };
            }
            // Anything that is not a record is never replaced.
            if (!isPlainObject(current)) { outcome = { corrupt: true }; return undefined; }
            const stored = typeof current.updatedAt === 'string' ? current.updatedAt : '';
            if ((sent || '') !== stored) { outcome = { conflict: true }; return undefined; }
            const stamp = nextStamp(stored, now);
            outcome = { ok: true };
            return { ...value, createdAt: current.createdAt || stamp, updatedAt: stamp };
        }));
        if (outcome && outcome.corrupt) {
            return res.status(500).json({ status: "error", message: "The stored SAT Prep data is in an unexpected format. Nothing was changed" });
        }
        if (!result.committed || !outcome || !outcome.ok) {
            return res.status(409).json({ status: "error", message: "The SAT Prep page was changed elsewhere. Reload it and apply your edits again" });
        }
        res.status(200).json({ status: "success", data: normalizeSatPrep(result.snapshot.val()) });
    }, 'update'));

    router.use(bodyErrorHandler);

    return router;
};

module.exports = { createSatPrepRouter, SAT_PREP_BODY_LIMIT };
