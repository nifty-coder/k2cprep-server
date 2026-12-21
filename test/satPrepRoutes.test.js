const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { FakeDb } = require('./helpers/fakeDb');
const { createProgramRouter } = require('../src/routes/programs');
const { defaultJsonExceptPrograms } = require('../src/middleware/bodyParsers');
const { createSatPrepRouter } = require('../src/routes/satPrep');
const { DbTimeoutError, withTimeout: realWithTimeout } = require('../src/lib/dbHelpers');
const { SEED_SAT_PREP, buildSeedRecord } = require('../src/data/satPrepSeed');

const withTimeout = (p) => realWithTimeout(p, 150);
const T0 = '2026-01-01T00:00:00.000Z';

// Stubbed auth: "Bearer admin" passes, "Bearer user" is 403, anything else 401.
const requireAdmin = (req, res, next) => {
    const h = req.headers.authorization || '';
    if (h === 'Bearer admin') return next();
    if (h === 'Bearer user') return res.status(403).json({ status: 'error', message: 'Not authorized' });
    return res.status(401).json({ status: 'error', message: 'Missing or invalid token' });
};

const startApp = async (db, { configured = true, now } = {}) => {
    const app = express();
    app.use(defaultJsonExceptPrograms());
    const deps = { getDb: () => (configured ? db : null), requireAdmin, withTimeout, DbTimeoutError, now };
    app.use('/api', createProgramRouter(deps));
    app.use('/api', createSatPrepRouter(deps));
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const call = async (method, path, { body, auth = 'Bearer admin', raw } = {}) => {
        const headers = {};
        if (auth) headers.Authorization = auth;
        if (body !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
        const res = await fetch(base + path, { method, headers, body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined });
        return { status: res.status, json: await res.json().catch(() => null) };
    };
    return { call, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
};

const seeded = (options) => new FakeDb({ programs: { 'sat-prep': buildSeedRecord(T0).record } }, options);
const body = (over = {}) => ({ ...structuredClone(SEED_SAT_PREP), ...over });

const withApp = (name, makeDb, fn, opts) => test(name, async () => {
    const db = makeDb();
    const app = await startApp(db, opts);
    try { await fn(app, db); } finally { await app.close(); }
});

withApp('public and admin GET return null when absent', () => new FakeDb({}), async ({ call }) => {
    assert.deepEqual((await call('GET', '/sat-prep', { auth: null })).json, { status: 'success', data: null });
    assert.deepEqual((await call('GET', '/admin/sat-prep')).json, { status: 'success', data: null });
});

withApp('public and admin GET return the record with arrays', () => seeded(), async ({ call }) => {
    for (const [path, auth] of [['/sat-prep', null], ['/admin/sat-prep', 'Bearer admin']]) {
        const r = await call('GET', path, { auth });
        assert.equal(r.status, 200);
        assert.deepEqual(r.json.data, buildSeedRecord(T0).record);
    }
});

withApp('admin routes need a token', () => seeded(), async ({ call }, db) => {
    const before = JSON.stringify(db.root);
    for (const [method, path] of [['GET', '/admin/sat-prep'], ['PUT', '/sat-prep']]) {
        const b = method === 'PUT' ? body({ updatedAt: T0 }) : undefined;
        assert.equal((await call(method, path, { body: b, auth: null })).status, 401);
        assert.equal((await call(method, path, { body: b, auth: 'Bearer user' })).status, 403);
    }
    // Auth comes before body parsing.
    assert.equal((await call('PUT', '/sat-prep', { raw: '{bad', auth: null })).status, 401);
    assert.equal(JSON.stringify(db.root), before);
});

withApp('PUT creates when absent', () => new FakeDb({}), async ({ call }, db) => {
    const r = await call('PUT', '/sat-prep', { body: body({ updatedAt: null, createdAt: 'mine' }) });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data, buildSeedRecord(T0).record);
    assert.equal(db.get('programs/sat-prep/createdAt'), T0);
}, { now: () => new Date(T0) });

withApp('PUT with an updatedAt while nothing is stored is a conflict', () => new FakeDb({}), async ({ call }, db) => {
    assert.equal((await call('PUT', '/sat-prep', { body: body({ updatedAt: T0 }) })).status, 409);
    assert.equal(db.get('programs/sat-prep'), null);
});

withApp('PUT updates with a matching updatedAt and rejects stale ones', () => seeded({ staleFirstRun: true }), async ({ call }, db) => {
    const r = await call('PUT', '/sat-prep', { body: body({ title: 'New', updatedAt: T0 }) });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.title, 'New');
    assert.equal(r.json.data.createdAt, T0);
    assert.ok(r.json.data.updatedAt > T0);

    for (const updatedAt of [T0, null, undefined]) {
        const stale = await call('PUT', '/sat-prep', { body: body({ title: 'Stale', updatedAt }) });
        assert.equal(stale.status, 409);
        assert.match(stale.json.message, /changed elsewhere/);
    }
    assert.equal(db.get('programs/sat-prep/title'), 'New');
}, { now: () => new Date(T0) });

withApp('PUT validation errors are 400 with paths and change nothing', () => seeded(), async ({ call }, db) => {
    const before = JSON.stringify(db.root);
    const b = body({ updatedAt: T0 });
    b.options[1].name = '';
    b.plans[0].highlighted = true;
    b.plans[1].highlighted = true;
    const r = await call('PUT', '/sat-prep', { body: b });
    assert.equal(r.status, 400);
    assert.equal(r.json.message, 'Validation failed');
    assert.deepEqual(Object.keys(r.json.errors).sort(), ['options.1.name', 'plans.1.highlighted']);
    assert.deepEqual(Object.keys((await call('PUT', '/sat-prep', { body: body({ updatedAt: 5 }) })).json.errors), ['updatedAt']);
    assert.equal(JSON.stringify(db.root), before);
});

withApp('empty lists and cells survive the database dropping them', () => new FakeDb({}), async ({ call }, db) => {
    const b = body({ highlights: [], addOns: [], addOnsHeading: '' });
    b.plans[0].badge = null;
    b.plans[0].values.full = { price: '', cells: {} };
    const saved = (await call('PUT', '/sat-prep', { body: b })).json.data;
    assert.equal(db.get('programs/sat-prep/highlights'), null);
    const read = (await call('GET', '/sat-prep', { auth: null })).json.data;
    assert.deepEqual(read, saved);
    assert.deepEqual(read.highlights, []);
    assert.deepEqual(read.addOns, []);
    assert.equal(read.plans[0].badge, null);
    assert.deepEqual(read.plans[0].values.full.cells['best-for'], []);
});

withApp('a stored value that is not a record is never replaced', () => new FakeDb({ programs: { 'sat-prep': 'junk' } }), async ({ call }, db) => {
    assert.equal((await call('GET', '/sat-prep', { auth: null })).json.data, null);
    assert.equal((await call('PUT', '/sat-prep', { body: body() })).status, 500);
    assert.equal(db.get('programs/sat-prep'), 'junk');
});

withApp('bodies over 100 kb are accepted up to 1 MB', () => seeded(), async ({ call }) => {
    const pad = (n) => body({ updatedAt: T0, unused: 'x'.repeat(n) });
    assert.equal((await call('PUT', '/sat-prep', { body: pad(200000) })).status, 200);
    assert.equal((await call('PUT', '/sat-prep', { body: pad(1100000) })).status, 413);
    assert.equal((await call('PUT', '/sat-prep', { raw: '{bad' })).status, 400);
});

withApp('not configured is 503', () => new FakeDb({}), async ({ call }) => {
    assert.equal((await call('GET', '/sat-prep', { auth: null })).status, 503);
    assert.equal((await call('GET', '/admin/sat-prep')).status, 503);
    assert.equal((await call('PUT', '/sat-prep', { body: body() })).status, 503);
}, { configured: false });

withApp('database timeouts are 503', () => new FakeDb({}, { hang: true }), async ({ call }) => {
    assert.equal((await call('GET', '/sat-prep', { auth: null })).status, 503);
    assert.equal((await call('PUT', '/sat-prep', { body: body() })).status, 503);
});

withApp('SAT writes leave the programs next to it alone and never touch /satPrep', () => new FakeDb({ programs: { other: { title: 'Other' } } }), async ({ call }, db) => {
    assert.equal((await call('PUT', '/sat-prep', { body: body() })).status, 200);
    assert.deepEqual(db.get('programs/other'), { title: 'Other' });
    assert.equal(db.get('programs/sat-prep/title'), SEED_SAT_PREP.title);
    assert.equal(db.get('satPrep'), null);
});
