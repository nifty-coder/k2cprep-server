const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { FakeDb } = require('./helpers/fakeDb');
const { defaultJsonExceptPrograms } = require('../src/middleware/bodyParsers');
const { createMetricsRouter } = require('../src/routes/metrics');
const { createHealthRouter } = require('../src/routes/health');
const { normalizePath, referrerHost, parseEvent } = require('../src/validation/metricsValidation');
const { DbTimeoutError, withTimeout: realWithTimeout } = require('../src/lib/dbHelpers');

const withTimeout = (p) => realWithTimeout(p, 150);
const T0 = '2026-03-10T12:00:00.000Z';
const DAY = '2026-03-10';

// Stubbed auth: "Bearer admin" passes, "Bearer user" is 403, anything else 401.
const requireAdmin = (req, res, next) => {
    const h = req.headers.authorization || '';
    if (h === 'Bearer admin') return next();
    if (h === 'Bearer user') return res.status(403).json({ status: 'error', message: 'Not authorized' });
    return res.status(401).json({ status: 'error', message: 'Missing or invalid token' });
};

const withApp = (name, fn, { initial = {}, options, configured = true } = {}) => test(name, async () => {
    const db = new FakeDb(initial, options);
    const clock = { now: new Date(T0) };
    const app = express();
    app.use(defaultJsonExceptPrograms());
    const router = createMetricsRouter({ getDb: () => (configured ? db : null), requireAdmin, withTimeout, DbTimeoutError, now: () => clock.now });
    app.use('/api', router);
    app.use('/api', createHealthRouter({ getDb: () => (configured ? db : null), requireAdmin, withTimeout, now: () => clock.now }));
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const call = async (method, path, { body, auth = 'Bearer admin', raw, headers: extra = {} } = {}) => {
        const headers = { ...extra };
        if (auth) headers.Authorization = auth;
        if (body !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
        const res = await fetch(base + path, { method, headers, body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined });
        const text = await res.text();
        return { status: res.status, json: text ? JSON.parse(text) : null };
    };
    // A visitor's event: no token.
    const send = (event, headers) => call('POST', '/metrics/event', { body: { path: '/', ...event }, auth: null, headers });
    try { await fn({ call, send, db, clock, router }); }
    finally { await new Promise((r) => { server.closeAllConnections(); server.close(r); }); }
});

test('paths and referrers are normalized', () => {
    assert.deepEqual(['/', '/programs', '/programs/', '/why-k2c?x=1#y', '/nope', '/contact/extra'].map(normalizePath),
        ['/', '/programs', '/programs', '/why-k2c', '/other', '/other']);
    for (const p of ['/admin', '/admin/programs', '/Admin?x=1']) assert.equal(normalizePath(p), null);
    assert.equal(referrerHost(''), '(direct)');
    assert.equal(referrerHost(undefined), '(direct)');
    assert.equal(referrerHost('not a url'), '(direct)');
    assert.equal(referrerHost('https://WWW.Google.com/search?q=secret'), 'google.com');
    for (const u of ['https://k2cprep.com/a', 'https://www.ktocprep.com', 'https://k2cprep-website.web.app/', 'http://localhost:5173/x']) {
        assert.equal(referrerHost(u), '(internal)');
    }
});

test('event validation', () => {
    for (const bad of [null, [], {}, { type: 'contact_sent', path: '/' }, { type: 'pageview' }, { type: 'pageview', path: 'programs' },
        { type: 'pageview', path: `/${'a'.repeat(120)}` }, { type: 'pageview', path: '/', device: 'watch' },
        { type: 'pageview', path: '/', referrer: 5 }, { type: 'js_error', path: '/', detail: {} }]) {
        assert.equal(parseEvent(bad), null, JSON.stringify(bad));
    }
    assert.equal(parseEvent({ type: 'pageview', path: `/?${'q'.repeat(500)}` }).event.path, '/');
    assert.equal(parseEvent({ type: 'plan_contact_click', path: '/', detail: 'x'.repeat(100) }).event.label.length, 80);
    assert.equal(parseEvent({ type: 'js_error', path: '/', detail: `a\u0000\nb ${'x'.repeat(300)}` }).event.message.length, 200);
    assert.equal(parseEvent({ type: 'js_error', path: '/', detail: 'bad input kid@example.com here' }).event.message, 'bad input [email] here');
});

withApp('a pageview is counted under its UTC day', async ({ send, db, clock }) => {
    assert.equal((await send({ type: 'pageview', path: '/programs?x=1', referrer: 'https://www.google.com/x', device: 'mobile' })).status, 204);
    await send({ type: 'pageview', path: '/', referrer: '' });
    assert.deepEqual(db.get(`metrics/daily/${DAY}`), {
        totals: { pageview: 2 },
        pages: { '|programs': 1, '|': 1 },
        referrers: { 'google,com': 1, '(direct)': 1 },
        devices: { mobile: 1 }
    });
    clock.now = new Date('2026-03-11T00:00:01.000Z');
    await send({ type: 'pageview' });
    assert.equal(db.get('metrics/daily/2026-03-11/totals/pageview'), 1);
    assert.equal(db.get(`metrics/daily/${DAY}/totals/pageview`), 2);
}, { options: { staleFirstRun: true } });

withApp('plan contact clicks use a safe key and keep the readable label', async ({ send, db }) => {
    await send({ type: 'plan_contact_click', path: '/programs', detail: 'Comprehensive – Full SAT' });
    await send({ type: 'plan_contact_click', path: '/programs', detail: 'A.P. #1 [x]/$' });
    await send({ type: 'plan_contact_click', path: '/programs', detail: '__proto__' });
    assert.equal(db.get(`metrics/daily/${DAY}/planContacts/Comprehensive – Full SAT`), 1);
    assert.equal(db.get(`metrics/daily/${DAY}/planContacts/A_P_ _1 _x___`), 1);
    assert.equal(db.get('metrics/labels/A_P_ _1 _x___'), 'A.P. #1 [x]/$');
    assert.equal(db.get('metrics/labels/___proto__'), '__proto__');
    assert.equal(db.get(`metrics/daily/${DAY}/totals/plan_contact_click`), 3);
});

withApp('admin pages and bots are ignored', async ({ send, db }) => {
    assert.equal((await send({ type: 'pageview', path: '/admin/programs' })).status, 204);
    for (const ua of ['Googlebot/2.1', 'SomeCrawler', 'Baiduspider', 'Yahoo! Slurp', 'HeadlessChrome', 'Chrome-Lighthouse', 'BingPreview']) {
        assert.equal((await send({ type: 'pageview' }, { 'User-Agent': ua })).status, 204);
    }
    assert.equal(db.writes, 0);
});

withApp('malformed and oversized bodies are rejected', async ({ call, db }) => {
    const post = (opts) => call('POST', '/metrics/event', { auth: null, ...opts });
    assert.equal((await post({ raw: '{bad' })).status, 400);
    assert.equal((await post({ raw: '[1]' })).status, 400);
    assert.equal((await post({})).status, 400);
    assert.equal((await post({ body: { type: 'pageview', path: '/', pad: 'x'.repeat(3000) } })).status, 413);
    assert.equal(db.writes, 0);
});

withApp('60 events per minute per address, then silently dropped', async ({ send, db, clock }) => {
    const from = (ip) => ({ 'X-Forwarded-For': `${ip}, 10.0.0.1` });
    for (let i = 0; i < 65; i += 1) assert.equal((await send({ type: 'pageview' }, from('1.1.1.1'))).status, 204);
    assert.equal(db.get(`metrics/daily/${DAY}/totals/pageview`), 60);
    await send({ type: 'pageview' }, from('2.2.2.2'));
    assert.equal(db.get(`metrics/daily/${DAY}/totals/pageview`), 61);
    clock.now = new Date(clock.now.getTime() + 60000);
    await send({ type: 'pageview' }, from('1.1.1.1'));
    assert.equal(db.get(`metrics/daily/${DAY}/totals/pageview`), 62);
    assert.ok(!JSON.stringify(db.root).includes('1.1.1.1'));
});

withApp('20 errors per minute in total', async ({ send, db }) => {
    for (let i = 0; i < 25; i += 1) await send({ type: 'js_error', detail: 'boom' }, { 'X-Forwarded-For': `9.9.9.${i}` });
    assert.equal(db.get(`metrics/daily/${DAY}/totals/js_error`), 20);
    assert.equal(Object.values(db.get('metrics/errors'))[0].count, 20);
    await send({ type: 'pageview' });
    assert.equal(db.get(`metrics/daily/${DAY}/totals/pageview`), 1);
});

withApp('the same error is grouped and the oldest is dropped beyond 100', async ({ send, db, clock, call }) => {
    for (let i = 0; i < 101; i += 1) {
        clock.now = new Date(Date.parse(T0) + i * 60000);
        await send({ type: 'js_error', path: '/programs', detail: `error ${i}` });
    }
    let messages = Object.values(db.get('metrics/errors')).map((e) => e.message);
    assert.equal(messages.length, 100);
    assert.ok(!messages.includes('error 0'));

    clock.now = new Date(Date.parse(T0) + 200 * 60000);
    await send({ type: 'js_error', path: '/programs', detail: 'error 1' });
    const report = (await call('GET', '/admin/metrics?days=7')).json.data;
    assert.equal(report.errors.length, 50);
    assert.deepEqual(report.errors[0], {
        message: 'error 1', path: '/programs', count: 2,
        firstSeen: new Date(Date.parse(T0) + 60000).toISOString(), lastSeen: clock.now.toISOString()
    });

    assert.equal((await call('DELETE', '/admin/metrics/errors')).status, 204);
    assert.equal(db.get('metrics/errors'), null);
    assert.ok(db.get(`metrics/daily/${DAY}/totals`));
});

withApp('the report has every day zero-filled and sorted top lists', async ({ call }) => {
    const r = await call('GET', '/admin/metrics?days=7');
    assert.equal(r.status, 200);
    const d = r.json.data;
    assert.deepEqual([d.days, d.from, d.to, d.series.length], [7, '2026-03-04', DAY, 7]);
    assert.deepEqual(d.series[0], { day: '2026-03-04', pageview: 0, plan_contact_click: 0, contact_sent: 0, contact_failed: 0, js_error: 0 });
    assert.equal(d.series[6].pageview, 5);
    assert.deepEqual(d.totals, { pageview: 8, plan_contact_click: 3, contact_sent: 1, contact_failed: 0, js_error: 0 });
    assert.deepEqual(d.pages, [{ path: '/programs', views: 6 }, { path: '/', views: 2 }]);
    assert.equal(d.referrers.length, 20);
    assert.deepEqual(d.referrers[0], { host: 'google.com', views: 100 });
    assert.deepEqual(d.devices, { mobile: 3, tablet: 0, desktop: 0 });
    assert.deepEqual(d.planContacts, [{ label: 'B.', clicks: 2 }, { label: 'A', clicks: 1 }]);
    assert.deepEqual(d.errors, []);
    assert.equal((await call('GET', '/admin/metrics')).json.data.series.length, 30);
    assert.equal((await call('GET', '/admin/metrics?days=90')).json.data.series.length, 90);
    for (const bad of ['1', '31', 'x', '']) assert.equal((await call('GET', `/admin/metrics?days=${bad}`)).status, 400);
}, {
    initial: {
        metrics: {
            labels: { A: 'A', B_: 'B.' },
            daily: {
                '2026-03-03': { totals: { pageview: 99 } },
                '2026-03-09': { totals: { pageview: 3, plan_contact_click: 1, contact_sent: 1 }, pages: { '|programs': 3 }, devices: { mobile: 1 }, planContacts: { B_: 1 } },
                [DAY]: {
                    totals: { pageview: 5, plan_contact_click: 2 }, pages: { '|': 2, '|programs': 3 }, devices: { mobile: 2 }, planContacts: { A: 1, B_: 1 },
                    referrers: { ...Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`site${i},com`, i + 1])), 'google,com': 100 }
                }
            }
        }
    }
});

withApp('days older than 400 are deleted, once per day', async ({ send, db }) => {
    // 2025-02-03 is 400 days before 2026-03-10.
    await send({ type: 'pageview' });
    assert.deepEqual(Object.keys(db.get('metrics/daily')).sort(), ['2025-02-03', DAY]);
    db.set('metrics/daily/2020-01-01/totals/pageview', 1);
    await send({ type: 'pageview' });
    assert.ok(db.get('metrics/daily/2020-01-01'));
}, { initial: { metrics: { daily: { '2025-02-02': { totals: { pageview: 1 } }, '2025-02-03': { totals: { pageview: 1 } } } } } });

withApp('the server can count contact results', async ({ router, db }) => {
    await router.recordEvent('contact_sent');
    await router.recordEvent('contact_failed');
    assert.deepEqual(db.get(`metrics/daily/${DAY}/totals`), { contact_sent: 1, contact_failed: 1 });
});

withApp('a hanging database never fails a visitor or the contact handler', async ({ send, router, call }) => {
    assert.equal((await send({ type: 'pageview' })).status, 204);
    await router.recordEvent('contact_sent');
    assert.equal((await call('GET', '/admin/metrics')).status, 503);
    const health = await call('GET', '/admin/health');
    assert.deepEqual(health.json.data.database, { ok: false, latencyMs: null });
}, { options: { hang: true } });

withApp('not configured: events are dropped and admin reads are 503', async ({ send, router, call }) => {
    assert.equal((await send({ type: 'pageview' })).status, 204);
    await router.recordEvent('contact_sent');
    assert.equal((await call('GET', '/admin/metrics')).status, 503);
}, { configured: false });

withApp('admin endpoints need an admin token', async ({ call, db }) => {
    for (const [method, path] of [['GET', '/admin/metrics'], ['DELETE', '/admin/metrics/errors'], ['GET', '/admin/health']]) {
        assert.equal((await call(method, path, { auth: null })).status, 401);
        assert.equal((await call(method, path, { auth: 'Bearer user' })).status, 403);
    }
    assert.equal(db.writes, 0);
});

withApp('health reports what is configured without any values', async ({ call }) => {
    const keys = ['SMTP_USER', 'SMTP_PASS', 'ABSTRACT_API_KEY', 'ADMIN_EMAILS'];
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    try {
        Object.assign(process.env, { SMTP_USER: 'secret-user', SMTP_PASS: 'secret-pass', ADMIN_EMAILS: 'a@x.test, b@x.test,' });
        delete process.env.ABSTRACT_API_KEY;
        const r = await call('GET', '/admin/health');
        assert.equal(r.status, 200);
        const d = r.json.data;
        assert.deepEqual(Object.keys(d), ['database', 'email', 'emailValidation', 'adminCount', 'uptimeSeconds', 'node', 'version', 'time']);
        assert.equal(d.database.ok, true);
        assert.equal(typeof d.database.latencyMs, 'number');
        assert.deepEqual([d.email, d.emailValidation, d.adminCount], [{ configured: true }, { configured: false }, 2]);
        assert.deepEqual([d.node, d.version, d.time], [process.version, '1.0.0', T0]);
        assert.ok(!/secret|x\.test/.test(JSON.stringify(r.json)));
    } finally {
        for (const k of keys) {
            if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
        }
    }
});
