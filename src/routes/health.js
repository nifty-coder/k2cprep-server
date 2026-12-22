const express = require('express');
const { getSmtpCredentials, getAbstractApiKey, getAdminEmails } = require('../config/env');
const { version } = require('../../package.json');

// Public liveness check, mounted at the root.
const createRootRouter = () => {
    const router = express.Router();
    router.get('/', (req, res) => {
        res.send('Hello World! Server is running.');
    });
    return router;
};

// Admin health report, mounted under /api. Reports whether settings are present, never their values.
const createHealthRouter = ({ getDb, requireAdmin, withTimeout, now = () => new Date() }) => {
    const router = express.Router();

    router.get('/admin/health', requireAdmin, async (req, res) => {
        const database = { ok: false, latencyMs: null };
        const started = Date.now();
        try {
            const db = getDb();
            if (db) {
                await withTimeout(db.ref('metrics/health').once('value'));
                database.ok = true;
                database.latencyMs = Date.now() - started;
            }
        } catch (error) {
            console.error('Health check: database unavailable');
        }
        const smtp = getSmtpCredentials();
        res.status(200).json({
            status: "success",
            data: {
                database,
                email: { configured: Boolean(smtp.user && smtp.pass) },
                emailValidation: { configured: Boolean(getAbstractApiKey()) },
                adminCount: getAdminEmails().length,
                uptimeSeconds: Math.floor(process.uptime()),
                node: process.version,
                version,
                time: now().toISOString()
            }
        });
    });

    return router;
};

module.exports = { createRootRouter, createHealthRouter };
