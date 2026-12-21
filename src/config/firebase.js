const { initializeApp, cert, getApps, deleteApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { getAuth } = require('firebase-admin/auth');

let state = null; // { db, auth } or { db: null, auth: null }

const parseServiceAccount = (raw) => {
    const text = raw.trim();
    const json = text.startsWith('{') ? text : Buffer.from(text, 'base64').toString('utf8');
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || !parsed.private_key || !parsed.client_email) {
        throw new Error('missing fields');
    }
    return parsed;
};

const init = () => {
    const databaseURL = (process.env.FIREBASE_DATABASE_URL || '').trim();
    const emulator = (process.env.FIREBASE_DATABASE_EMULATOR_HOST || '').trim();
    try {
        if (!databaseURL) {
            console.error('Firebase not configured: FIREBASE_DATABASE_URL is missing');
            return { db: null, auth: null };
        }
        let options;
        if (emulator && !(process.env.FIREBASE_SERVICE_ACCOUNT || '').trim()) {
            const projectId = (process.env.GCLOUD_PROJECT || '').trim();
            if (!projectId) {
                console.error('Firebase emulator mode requires GCLOUD_PROJECT');
                return { db: null, auth: null };
            }
            options = { projectId, databaseURL };
        } else {
            const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
            if (!raw || !raw.trim()) {
                console.error('Firebase not configured: FIREBASE_SERVICE_ACCOUNT is missing');
                return { db: null, auth: null };
            }
            let account;
            try {
                account = parseServiceAccount(raw);
            } catch (e) {
                console.error('Firebase not configured: FIREBASE_SERVICE_ACCOUNT is malformed (expected service account JSON or base64 JSON)');
                return { db: null, auth: null };
            }
            options = { credential: cert(account), databaseURL };
        }
        const app = initializeApp(options);
        return { db: getDatabase(app), auth: getAuth(app) };
    } catch (e) {
        console.error('Firebase initialization failed:', e && e.code ? e.code : 'unknown error');
        return { db: null, auth: null };
    }
};

const getFirebase = () => {
    if (!state) state = init();
    return state;
};

const isConfigured = () => getFirebase().db !== null;

// Test helper: drop the cached state and delete any initialized apps.
const resetFirebase = async () => {
    state = null;
    await Promise.all(getApps().map((a) => deleteApp(a)));
};

module.exports = { getFirebase, isConfigured, resetFirebase };
