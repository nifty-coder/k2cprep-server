// Records metric events in the database.
const { safeKey, pathKey, hostKey, errorKey } = require('../validation/metricsValidation');
const { dayOf, daysBefore, node, count } = require('./metricsReport');

const DAILY_PATH = 'metrics/daily';
const LABELS_PATH = 'metrics/labels';
const ERRORS_PATH = 'metrics/errors';
const RETENTION_DAYS = 400;
const MAX_ERRORS = 100;

const createMetricsRecorder = ({ getDb, withTimeout, DbTimeoutError, now }) => {
    let prunedOn = null;

    const read = async (db, path) => (await withTimeout(db.ref(path).once('value'))).val();
    const increment = (db, path) => withTimeout(db.ref(path).transaction((current) => count(current) + 1));

    const recordError = (db, { message, path }, at) => {
        const key = errorKey(message, path);
        return withTimeout(db.ref(ERRORS_PATH).transaction((current) => {
            const all = { ...node(current) };
            const old = node(all[key]);
            all[key] = { message, path, count: count(old.count) + 1, firstSeen: old.firstSeen || at, lastSeen: at };
            const keys = Object.keys(all);
            if (keys.length > MAX_ERRORS) {
                keys.sort((a, b) => String(node(all[a]).lastSeen).localeCompare(String(node(all[b]).lastSeen)));
                for (const k of keys.slice(0, keys.length - MAX_ERRORS)) delete all[k];
            }
            return all;
        }));
    };

    // At most once per day per process.
    const prune = async (db, date) => {
        const today = dayOf(date);
        if (prunedOn === today) return;
        prunedOn = today;
        const cutoff = daysBefore(date, RETENTION_DAYS);
        const old = Object.keys(node(await read(db, DAILY_PATH))).filter((day) => day < cutoff);
        await Promise.all(old.map((day) => withTimeout(db.ref(`${DAILY_PATH}/${day}`).set(null))));
    };

    const store = async (db, event) => {
        const date = now();
        const day = `${DAILY_PATH}/${dayOf(date)}`;
        const writes = [increment(db, `${day}/totals/${event.type}`)];
        if (event.type === 'pageview') {
            writes.push(increment(db, `${day}/pages/${pathKey(event.path)}`));
            writes.push(increment(db, `${day}/referrers/${hostKey(event.referrer)}`));
            if (event.device) writes.push(increment(db, `${day}/devices/${event.device}`));
        } else if (event.type === 'plan_contact_click' && event.label) {
            const key = safeKey(event.label);
            writes.push(increment(db, `${day}/planContacts/${key}`));
            writes.push(withTimeout(db.ref(`${LABELS_PATH}/${key}`).set(event.label)));
        } else if (event.type === 'js_error') {
            writes.push(recordError(db, event, date.toISOString()));
        }
        await Promise.all(writes);
        await prune(db, date);
    };

    // Never rejects: losing a count must not affect the request that caused it.
    const tryStore = async (event) => {
        try {
            const db = getDb();
            if (db) await store(db, event);
        } catch (error) {
            console.error('Metrics write failed:', error instanceof DbTimeoutError ? 'timeout' : (error && error.code) || 'unknown error');
        }
    };

    return { read, tryStore, recordEvent: (type) => tryStore({ type }) };
};

module.exports = { createMetricsRecorder, DAILY_PATH, LABELS_PATH, ERRORS_PATH, RETENTION_DAYS, MAX_ERRORS };
