const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { FakeDb } = require('./helpers/fakeDb');
const { buildSeedRecord: buildSatRecord } = require('../src/data/satPrepSeed');
const { createProgramRouter } = require('../src/routes/programs');
const { defaultJsonExceptPrograms } = require('../src/middleware/bodyParsers');
const { readValidTags } = require('../src/services/programStore');
const { createTestimonialRouter } = require('../src/routes/testimonials');
const { DbTimeoutError, withTimeout: realWithTimeout } = require('../src/lib/dbHelpers');
const { buildSeedRecords } = require('../src/data/programsSeed');
const { LIMITS } = require('../src/validation/programValidation');

const withTimeout = (p) => realWithTimeout(p, 150);

// Stubbed auth: "Bearer admin" passes, "Bearer user" is 403, anything else 401.
const requireAdmin = (req, res, next) => {
    const h = req.headers.authorization || '';
    if (!h) return res.status(401).json({ status: 'error', message: 'Missing authorization token' });
    if (h === 'Bearer admin') return next();
    if (h === 'Bearer user') return res.status(403).json({ status: 'error', message: 'Not authorized' });
    return res.status(401).json({ status: 'error', message: 'Invalid or expired token' });
};

const startApp = async (db, { configured = true, now } = {}) => {
    const app = express();
    app.use(defaultJsonExceptPrograms());
    app.post('/api/contact', (req, res) => res.status(200).json({ status: 'success', size: JSON.stringify(req.body).length }));
    const getDb = () => (configured ? db : null);
    app.use('/api', createProgramRouter({ getDb, requireAdmin, withTimeout, DbTimeoutError, now }));
    app.use('/api', createTestimonialRouter({ getDb, requireAdmin, withTimeout, DbTimeoutError, loadValidTags: () => readValidTags(db, withTimeout) }));
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const call = async (method, path, { body, auth = 'Bearer admin', raw } = {}) => {
        const headers = {};
        if (auth) headers.Authorization = auth;
        if (body !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
        const res = await fetch(base + path, { method, headers, body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined });
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch (e) { /* not json */ }
        return { status: res.status, json, text };
    };
    return { call, close: () => new Promise((r) => server.close(r)) };
};

const seeded = (extra = {}) => new FakeDb({ programs: buildSeedRecords('2026-01-01T00:00:00.000Z').records, ...extra });

const body = (over = {}) => ({
    title: 'Science Lab', description: 'Hands-on.', tab: 'school-subjects', layout: 'stack', theme: 'blue',
    icon: 'flask', ctaLabel: 'Enquire', groups: [{ name: 'Physics', items: [{ title: 'Mechanics' }, { title: 'Optics' }] }], ...over
});

const testimonial = (over = {}) => ({
    reviewerName: 'Maya', reviewerRole: 'Student', reviewDate: '2026-10-05',
    categories: ['sat'], quote: 'Great.', ...over
});

const withApp = (name, makeDb, fn, opts) => test(name, async () => {
    const db = makeDb();
    const app = await startApp(db, opts);
    try { await fn(app, db); } finally { await app.close(); }
});

withApp('public list hides hidden programs and sorts by order', () => seeded(), async ({ call }, db) => {
    let r = await call('PUT', '/programs/middle-school', { body: { ...(await call('GET', '/admin/programs')).json.data.find((p) => p.id === 'middle-school'), isVisible: false } });
    assert.equal(r.status, 200);
    r = await call('GET', '/programs', { auth: null });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data.map((p) => p.id), ['high-school', 'college-application']);
    assert.equal('usage' in r.json.data[0], false);
    const admin = await call('GET', '/admin/programs');
    assert.deepEqual(admin.json.data.map((p) => p.id), ['high-school', 'middle-school', 'college-application']);
    assert.equal(db.get('programs/middle-school/isVisible'), false);
});

withApp('public list is normalized even when stored data is malformed', () => new FakeDb({ programs: { good: { title: 'G', order: 1, groups: { 0: { name: 'x' } } }, junk: 'str', 'Bad Key': { title: 'x' }, nul: { groups: 5, tab: 7 } } }), async ({ call }) => {
    const r = await call('GET', '/programs', { auth: null });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data.map((p) => p.id), ['good', 'nul']);
    assert.equal(r.json.data[0].groups[0].items.length, 0);
});

withApp('public list of an empty database is empty', () => new FakeDb({}), async ({ call }) => {
    const r = await call('GET', '/programs', { auth: null });
    assert.deepEqual(r.json, { status: 'success', data: [] });
});

withApp('every admin route needs a token: 401 without, 403 for non-admins', () => seeded(), async ({ call }, db) => {
    const routes = [
        ['GET', '/admin/programs'], ['POST', '/programs', body()], ['PUT', '/programs/order', { ids: [] }],
        ['PUT', '/programs/high-school', body()], ['DELETE', '/programs/high-school']
    ];
    const before = JSON.stringify(db.root);
    for (const [method, path, b] of routes) {
        assert.equal((await call(method, path, { body: b, auth: null })).status, 401, `${method} ${path} no token`);
        assert.equal((await call(method, path, { body: b, auth: 'Bearer nope' })).status, 401, `${method} ${path} bad token`);
        assert.equal((await call(method, path, { body: b, auth: 'Bearer user' })).status, 403, `${method} ${path} non-admin`);
    }
    assert.equal(JSON.stringify(db.root), before);
});

withApp('not configured returns 503 for public and admin reads', () => new FakeDb({}), async ({ call }) => {
    assert.equal((await call('GET', '/programs', { auth: null })).status, 503);
    assert.equal((await call('GET', '/admin/programs')).status, 503);
    assert.equal((await call('POST', '/programs', { body: body() })).status, 503);
}, { configured: false });

withApp('admin list includes usage counts from testimonials', () => seeded({
    testimonials: {
        a: { categories: ['high-school/geometry', 'sat'] }, b: { categories: ['high-school/geometry', 'high-school'] }, c: { categories: { 0: 'middle-school' } }, d: 'junk'
    }
}), async ({ call }) => {
    const r = await call('GET', '/admin/programs');
    const by = Object.fromEntries(r.json.data.map((p) => [p.id, p.usage]));
    assert.deepEqual(by['high-school'], { 'high-school/geometry': 2, 'high-school': 1 });
    assert.deepEqual(by['middle-school'], { 'middle-school': 1 });
    assert.deepEqual(by['college-application'], {});
});

withApp('create: generates id, places last, sets timestamps, returns 201', () => seeded(), async ({ call }, db) => {
    const r = await call('POST', '/programs', { body: body({ order: 0, createdAt: 'x', id: undefined }) });
    assert.equal(r.status, 201);
    assert.equal(r.json.data.id, 'science-lab');
    assert.equal(r.json.data.order, 3);
    assert.ok(r.json.data.createdAt && r.json.data.createdAt === r.json.data.updatedAt);
    assert.deepEqual(r.json.data.groups[0].items.map((i) => i.id), ['mechanics', 'optics']);
    assert.ok(db.get('programs/science-lab'));
    assert.equal(db.get('programs/high-school/order'), 0);
});

withApp('create into an empty database works, even with a stale first read', () => new FakeDb({}, { staleFirstRun: true }), async ({ call }) => {
    const r = await call('POST', '/programs', { body: body() });
    assert.equal(r.status, 201);
    assert.equal(r.json.data.order, 0);
});

withApp('create: explicit id is used; existing id is 409 and never overwritten', () => seeded(), async ({ call }, db) => {
    let r = await call('POST', '/programs', { body: { ...body(), id: 'my-lab' } });
    assert.equal(r.status, 201);
    assert.equal(r.json.data.id, 'my-lab');
    const before = JSON.stringify(db.get('programs/high-school'));
    r = await call('POST', '/programs', { body: { ...body({ title: 'Different Title' }), id: 'high-school' } });
    assert.equal(r.status, 409);
    assert.equal(JSON.stringify(db.get('programs/high-school')), before);
});

withApp('create: stale first read cannot overwrite an existing id', () => seeded(), async ({ call }, db) => {
    db.options.staleFirstRun = true;
    const before = JSON.stringify(db.get('programs/high-school'));
    const r = await call('POST', '/programs', { body: { ...body({ title: 'Other' }), id: 'high-school' } });
    assert.equal(r.status, 409);
    assert.equal(JSON.stringify(db.get('programs/high-school')), before);
});

withApp('create: generated id avoids collisions and reserved ids', () => seeded(), async ({ call }) => {
    let r = await call('POST', '/programs', { body: body({ title: 'High School' }) });
    assert.equal(r.json.data.id, 'high-school-2');
    r = await call('POST', '/programs', { body: body({ title: 'Order' }) });
    assert.equal(r.json.data.id, 'order-2');
});

withApp('create: duplicate title (case/space-insensitive) is 409', () => seeded(), async ({ call }) => {
    const r = await call('POST', '/programs', { body: body({ title: '  middle   SCHOOL math ' }) });
    assert.equal(r.status, 409);
    assert.match(r.json.message, /title/);
});

withApp('create: validation errors are 400 with paths; bad and reserved ids rejected', () => seeded(), async ({ call }) => {
    let r = await call('POST', '/programs', { body: body({ groups: [{ items: [{ title: '' }] }] }) });
    assert.equal(r.status, 400);
    assert.ok(r.json.errors['groups.0.items.0.title']);
    for (const id of ['order', 'sat', 'Bad Id', '__proto__', 7]) {
        r = await call('POST', '/programs', { body: { ...body(), id } });
        assert.equal(r.status, 400, String(id));
        assert.ok(r.json.errors.id);
    }
    r = await call('POST', '/programs', { body: body({ title: 'SAT Prep' }) });
    assert.equal(r.status, 400);
    r = await call('POST', '/programs', { raw: '[]' });
    assert.equal(r.status, 400);
    r = await call('POST', '/programs', { raw: '{bad json' });
    assert.equal(r.status, 400);
    assert.equal(r.json.status, 'error');
});

const adminProgram = async (call, id) => (await call('GET', '/admin/programs')).json.data.find((p) => p.id === id);

withApp('update: replaces editable fields, keeps order, createdAt and ids, moves updatedAt', () => seeded(), async ({ call }) => {
    const cur = await adminProgram(call, 'middle-school');
    const edited = JSON.parse(JSON.stringify(cur));
    edited.subtitle = 'New subtitle';
    edited.title = 'Middle School Maths';
    edited.order = 99;
    edited.createdAt = 'hacked';
    edited.groups[0].items[0].title = 'Sixth Grade';
    const r = await call('PUT', '/programs/middle-school', { body: edited });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.subtitle, 'New subtitle');
    assert.equal(r.json.data.order, cur.order);
    assert.equal(r.json.data.createdAt, cur.createdAt);
    assert.notEqual(r.json.data.updatedAt, cur.updatedAt);
    assert.equal(r.json.data.groups[0].items[0].id, 'math-6');
    assert.equal(r.json.data.groups[0].items[0].title, 'Sixth Grade');
    assert.equal(r.json.data.id, 'middle-school');
});

withApp('update: stale updatedAt is 409 and changes nothing; missing updatedAt is 400', () => seeded(), async ({ call }, db) => {
    const cur = await adminProgram(call, 'middle-school');
    const first = await call('PUT', '/programs/middle-school', { body: { ...cur, subtitle: 'one' } });
    assert.equal(first.status, 200);
    const stale = await call('PUT', '/programs/middle-school', { body: { ...cur, subtitle: 'two' } });
    assert.equal(stale.status, 409);
    assert.equal(db.get('programs/middle-school/subtitle'), 'one');
    const { updatedAt, ...noStamp } = cur;
    assert.equal((await call('PUT', '/programs/middle-school', { body: noStamp })).status, 400);
    assert.equal((await call('PUT', '/programs/middle-school', { body: { ...cur, updatedAt: 5 } })).status, 400);
});

withApp('update: two saves in the same millisecond still get different updatedAt', () => seeded(), async ({ call }) => {
    const cur = await adminProgram(call, 'middle-school');
    const r1 = await call('PUT', '/programs/middle-school', { body: { ...cur, subtitle: 'a' } });
    const r2 = await call('PUT', '/programs/middle-school', { body: { ...r1.json.data, subtitle: 'b' } });
    assert.equal(r2.status, 200);
    assert.ok(r2.json.data.updatedAt > r1.json.data.updatedAt);
}, { now: () => new Date('2026-06-01T00:00:00.000Z') });

withApp('update: id mismatch 400, bad id 404, unknown id 404', () => seeded(), async ({ call }) => {
    const cur = await adminProgram(call, 'middle-school');
    assert.equal((await call('PUT', '/programs/middle-school', { body: { ...cur, id: 'other' } })).status, 400);
    assert.equal((await call('PUT', '/programs/Bad%20Id', { body: cur })).status, 404);
    assert.equal((await call('PUT', '/programs/nope', { body: { ...cur, id: 'nope' } })).status, 404);
});

withApp('update: duplicate title is 409; own title is fine', () => seeded(), async ({ call }) => {
    const cur = await adminProgram(call, 'middle-school');
    const dup = await call('PUT', '/programs/middle-school', { body: { ...cur, title: 'high school subjects' } });
    assert.equal(dup.status, 409);
    const same = await call('PUT', '/programs/middle-school', { body: { ...cur, title: 'MIDDLE SCHOOL MATH' } });
    assert.equal(same.status, 200);
});

withApp('update: removing an item that testimonials use is 409 naming item and count; unused removal is fine', () => seeded({
    testimonials: { a: { categories: ['middle-school/math-7'] }, b: { categories: ['middle-school/math-7', 'sat'] } }
}), async ({ call }, db) => {
    const cur = await adminProgram(call, 'middle-school');
    const without = (id) => ({ ...cur, groups: [{ ...cur.groups[0], items: cur.groups[0].items.filter((i) => i.id !== id) }] });
    const r = await call('PUT', '/programs/middle-school', { body: without('math-7') });
    assert.equal(r.status, 409);
    assert.match(r.json.message, /7th Grade Math/);
    assert.match(r.json.message, /2 testimonials still use it/);
    assert.equal(Object.keys(db.get('programs/middle-school/groups/0/items')).length, 3);
    const ok = await call('PUT', '/programs/middle-school', { body: without('math-8') });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.data.groups[0].items.length, 2);
});

withApp('update: removing a whole group removes its items and is checked the same way', () => seeded({
    testimonials: { a: { categories: ['high-school/biology'] } }
}), async ({ call }) => {
    const cur = await adminProgram(call, 'high-school');
    const r = await call('PUT', '/programs/high-school', { body: { ...cur, groups: cur.groups.filter((g) => g.id !== 'science') } });
    assert.equal(r.status, 409);
    const ok = await call('PUT', '/programs/high-school', { body: { ...cur, groups: cur.groups.filter((g) => g.id !== 'computer-science') } });
    assert.equal(ok.status, 200);
});

withApp('update works with a stale (null) first read and 404s for a missing program', () => seeded(), async ({ call }, db) => {
    db.options.staleFirstRun = true;
    const cur = await adminProgram(call, 'middle-school');
    assert.equal((await call('PUT', '/programs/middle-school', { body: { ...cur, subtitle: 'x' } })).status, 200);
    assert.equal((await call('PUT', '/programs/ghost', { body: { ...cur, id: 'ghost' } })).status, 404);
});

withApp('update on an empty database is 404, not a crash', () => new FakeDb({}), async ({ call }) => {
    assert.equal((await call('PUT', '/programs/ghost', { body: { ...body(), updatedAt: '' } })).status, 404);
});

withApp('order: /order is not mistaken for an id; reorders and returns sorted list', () => seeded(), async ({ call, }, db) => {
    const r = await call('PUT', '/programs/order', { body: { ids: ['college-application', 'high-school', 'middle-school'] } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data.map((p) => p.id), ['college-application', 'high-school', 'middle-school']);
    assert.deepEqual(r.json.data.map((p) => p.order), [0, 1, 2]);
    assert.ok(r.json.data.every((p) => 'usage' in p));
    assert.equal(db.get('programs/high-school/title'), 'High School Subjects');
    const pub = await call('GET', '/programs', { auth: null });
    assert.deepEqual(pub.json.data.map((p) => p.id), ['college-application', 'high-school', 'middle-school']);
});

withApp('order: bad lists are 409 and change nothing; non-array is 400', () => seeded(), async ({ call }, db) => {
    const before = JSON.stringify(db.root);
    const bad = [
        ['high-school', 'middle-school'], ['high-school', 'middle-school', 'college-application', 'extra'],
        ['high-school', 'high-school', 'middle-school'], ['high-school', 'middle-school', 'ghost'], [], [1, 2, 3], [null, null, null]
    ];
    for (const ids of bad) assert.equal((await call('PUT', '/programs/order', { body: { ids } })).status, 409, JSON.stringify(ids));
    for (const b of [{}, { ids: 'x' }, { ids: { 0: 'high-school' } }, []]) assert.equal((await call('PUT', '/programs/order', { body: b })).status, 400);
    assert.equal(JSON.stringify(db.root), before);
});

withApp('order: works with a stale first read; empty database accepts only an empty list', () => seeded(), async ({ call }, db) => {
    db.options.staleFirstRun = true;
    assert.equal((await call('PUT', '/programs/order', { body: { ids: ['middle-school', 'high-school', 'college-application'] } })).status, 200);
});

withApp('order on an empty database', () => new FakeDb({}), async ({ call }) => {
    assert.equal((await call('PUT', '/programs/order', { body: { ids: [] } })).status, 200);
    assert.equal((await call('PUT', '/programs/order', { body: { ids: ['x'] } })).status, 409);
});

withApp('delete: removes an unused program; unknown is 404; used is 409', () => seeded({
    testimonials: { a: { categories: ['college-application/holistic-polish'] } }
}), async ({ call }, db) => {
    assert.equal((await call('DELETE', '/programs/middle-school')).status, 200);
    assert.equal(db.get('programs/middle-school'), null);
    assert.equal((await call('DELETE', '/programs/middle-school')).status, 404);
    assert.equal((await call('DELETE', '/programs/Bad%20Id')).status, 404);
    const r = await call('DELETE', '/programs/college-application');
    assert.equal(r.status, 409);
    assert.match(r.json.message, /1 testimonial uses it or its items/);
    assert.ok(db.get('programs/college-application'));
});

withApp('delete: a testimonial tagged with just the program id also blocks it', () => seeded({
    testimonials: { a: { categories: ['middle-school'] } }
}), async ({ call }) => {
    assert.equal((await call('DELETE', '/programs/middle-school')).status, 409);
});

withApp('delete: stale first read and deleting the last program', () => new FakeDb({ programs: { only: { title: 'Only', order: 0 } } }, { staleFirstRun: true }), async ({ call }, db) => {
    assert.equal((await call('DELETE', '/programs/only')).status, 200);
    assert.equal(db.get('programs'), null);
    assert.equal((await call('DELETE', '/programs/only')).status, 404);
});

withApp('timeouts are 503 on every route', () => new FakeDb({}, { hang: true }), async ({ call }) => {
    for (const [method, path, b] of [
        ['GET', '/programs', undefined], ['GET', '/admin/programs', undefined], ['POST', '/programs', body()],
        ['PUT', '/programs/order', { ids: [] }], ['PUT', '/programs/x', { ...body(), updatedAt: '' }], ['DELETE', '/programs/x', undefined]
    ]) {
        const r = await call(method, path, { body: b, auth: method === 'GET' && path === '/programs' ? null : 'Bearer admin' });
        assert.equal(r.status, 503, `${method} ${path}`);
        assert.equal(r.json.status, 'error');
    }
});

// ---- body limits ----

const maxProgram = (makeChar) => {
    const s = (n) => makeChar.repeat(n);
    return {
        title: s(80), subtitle: s(160), description: s(1000), tab: 'school-subjects', layout: 'columns', theme: 'green', icon: 'star',
        image: 'https://example.com/' + 'a'.repeat(1980), imagePosition: 'left', panelTitle: s(120), panelText: s(500), ctaLabel: s(60), isVisible: true, showOnHome: true,
        groups: Array.from({ length: LIMITS.groups }, (_, g) => ({
            id: `group-${g}`, name: s(60), icon: 'code',
            items: Array.from({ length: LIMITS.items }, (_, i) => ({ id: `item-${g}-${i}`, title: s(100), description: s(300), icon: 'star', shortLabel: s(40) }))
        }))
    };
};

withApp('a maximum-size valid program fits (plain and fully JSON-escaped)', () => new FakeDb({}), async ({ call }) => {
    const plain = maxProgram('x');
    assert.ok(JSON.stringify(plain).length > 100 * 1024, 'the test program must exceed the default 100 kb limit');
    let r = await call('POST', '/programs', { body: plain });
    assert.equal(r.status, 201);
    const escapedBody = JSON.stringify(maxProgram('é')).replace(/é/g, '\\u00e9');
    assert.ok(escapedBody.length < 1024 * 1024, `escaped size ${escapedBody.length}`);
    r = await call('POST', '/programs', { raw: escapedBody.replace('"title":"' + '\\u00e9'.repeat(80), '"title":"B' + '\\u00e9'.repeat(79)) });
    assert.equal(r.status, 201, r.text.slice(0, 200));
    const id = r.json.data.id;
    const put = await call('PUT', `/programs/${id}`, { body: { ...maxProgram('y'), title: 'y'.repeat(79), updatedAt: r.json.data.updatedAt } });
    assert.equal(put.status, 200);
});

withApp('program routes reject bodies over their own limit with 413 JSON; unauthenticated bodies are never parsed', () => new FakeDb({}), async ({ call }) => {
    const huge = JSON.stringify({ title: 'x'.repeat(1100 * 1024) });
    let r = await call('POST', '/programs', { raw: huge });
    assert.equal(r.status, 413);
    assert.equal(r.json.status, 'error');
    r = await call('POST', '/programs', { raw: huge, auth: null });
    assert.equal(r.status, 401);
});

withApp('public routes keep the default 100 kb limit', () => new FakeDb({}), async ({ call }) => {
    const small = await call('POST', '/contact', { body: { message: 'x'.repeat(1000) }, auth: null });
    assert.equal(small.status, 200);
    const big = await call('POST', '/contact', { body: { message: 'x'.repeat(150 * 1024) }, auth: null });
    assert.equal(big.status, 413);
});

// ---- testimonials against programs in the database ----

withApp('testimonial create validates categories against sat plus database programs (hidden too)', () => seeded(), async ({ call }, db) => {
    await call('PUT', '/programs/middle-school', { body: { ...(await adminProgram(call, 'middle-school')), isVisible: false } });
    for (const cat of ['sat', 'high-school', 'high-school/geometry', 'middle-school/math-6', 'college-application/holistic-polish']) {
        const r = await call('POST', '/testimonials', { body: testimonial({ categories: [cat] }) });
        assert.equal(r.status, 201, cat);
    }
    for (const cat of ['high-school/ghost', 'ghost', 'middle-school/algebra-1', 'order']) {
        const r = await call('POST', '/testimonials', { body: testimonial({ categories: [cat] }) });
        assert.equal(r.status, 400, cat);
        assert.ok(r.json.errors.categories);
    }
    assert.equal(Object.keys(db.get('testimonials')).length, 5);
});

withApp('a program added later becomes a valid category immediately', () => seeded(), async ({ call }) => {
    assert.equal((await call('POST', '/testimonials', { body: testimonial({ categories: ['science-lab/mechanics'] }) })).status, 400);
    await call('POST', '/programs', { body: body() });
    assert.equal((await call('POST', '/testimonials', { body: testimonial({ categories: ['science-lab/mechanics'] }) })).status, 201);
});

withApp('testimonial update validates categories the same way and keeps 404 for missing', () => seeded({ testimonials: { t1: { reviewerName: 'A', categories: ['sat'], createdAt: 'c' } } }), async ({ call }) => {
    assert.equal((await call('PUT', '/testimonials/t1', { body: testimonial({ categories: ['high-school/geometry'] }) })).status, 200);
    assert.equal((await call('PUT', '/testimonials/t1', { body: testimonial({ categories: ['ghost'] }) })).status, 400);
    assert.equal((await call('PUT', '/testimonials/missing', { body: testimonial() })).status, 404);
});

withApp('testimonial writes return 503 (not 400) when programs cannot be read', () => {
    const db = new FakeDb({ testimonials: { t1: { categories: ['sat'] } } });
    const realRef = db.ref.bind(db);
    db.ref = (p) => (p === 'programs' ? { once: () => new Promise(() => { }) } : realRef(p));
    return db;
}, async ({ call }, db) => {
    for (const [method, path] of [['POST', '/testimonials'], ['PUT', '/testimonials/t1']]) {
        const r = await call(method, path, { body: testimonial({ categories: ['not-a-real-tag'] }) });
        assert.equal(r.status, 503, `${method} ${path}`);
    }
    assert.equal(Object.keys(db.get('testimonials')).length, 1);
});

withApp('testimonial writes still need auth before touching programs', () => seeded(), async ({ call }) => {
    assert.equal((await call('POST', '/testimonials', { body: testimonial(), auth: null })).status, 401);
    assert.equal((await call('PUT', '/testimonials/t1', { body: testimonial(), auth: 'Bearer user' })).status, 403);
    assert.equal((await call('DELETE', '/testimonials/t1', { auth: null })).status, 401);
});

const listDb = () => new FakeDb({
    testimonials: {
        a: { reviewerName: 'A', reviewerRole: 'Student', gradeLevel: '11th Grade', reviewDate: '2026-03-01', categories: ['sat'], createdAt: '1' },
        b: { reviewerName: 'B', reviewerRole: 'Parent/Guardian', gradeLevel: 'Class of 2027', reviewDate: '2026-04-01', categories: ['high-school/geometry'], createdAt: '2' },
        c: { reviewerName: 'C', reviewerRole: 'Student', gradeLevel: '8th Grade', reviewDate: '2026-05-01', categories: { 0: 'middle-school/math-8', 1: 'sat' }, createdAt: '3' }
    }
});

withApp('GET /testimonials: public, unchanged shape, newest first', listDb, async ({ call }) => {
    const r = await call('GET', '/testimonials', { auth: null });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data.map((t) => t.id), ['c', 'b', 'a']);
    assert.deepEqual(Object.keys(r.json.data[0]).sort(),
        ['categories', 'createdAt', 'id', 'isVerified', 'pictureUrl', 'quote', 'rating', 'reviewDate', 'reviewerName', 'reviewerRole', 'updatedAt']);
    assert.ok(r.json.data.every((t) => !('gradeLevel' in t)));
});

withApp('GET /testimonials?category= accepts any well-formed tag; unknown tags are empty; malformed is 400', listDb, async ({ call }) => {
    const ids = async (q) => (await call('GET', `/testimonials?${q}`, { auth: null })).json.data.map((t) => t.id);
    assert.deepEqual(await ids('category=sat'), ['c', 'a']);
    assert.deepEqual(await ids('category=high-school'), ['b']);
    assert.deepEqual(await ids('category=middle-school'), ['c']);
    assert.deepEqual(await ids('category=middle-school/math-8'), ['c']);
    assert.deepEqual(await ids('category=some-new-program'), []);
    assert.deepEqual(await ids('category=high-school/never-existed'), []);
    for (const bad of ['Bad', 'a/b/c', 'a//b', '/a', 'a/', 'a%20b', 'a..b', '', 'x'.repeat(61), 'category=a&category=b']) {
        const q = bad.startsWith('category=') ? bad : `category=${bad}`;
        assert.equal((await call('GET', `/testimonials?${q}`, { auth: null })).status, 400, q);
    }
});

withApp('GET /testimonials ignores the retired grade query', listDb, async ({ call }) => {
    for (const q of ['grade=11th%20Grade', 'grade=', `grade=${'x'.repeat(41)}`, 'grade=a&grade=b']) {
        const r = await call('GET', `/testimonials?${q}`, { auth: null });
        assert.equal(r.status, 200, q);
        assert.deepEqual(r.json.data.map((t) => t.id), ['c', 'b', 'a'], q);
    }
});

withApp('testimonial writes accept and drop gradeLevel; an edit keeps the stored one', listDb, async ({ call }, db) => {
    const created = await call('POST', '/testimonials', { body: testimonial({ gradeLevel: '9th Grade', grade: '9th' }) });
    assert.equal(created.status, 201);
    assert.ok(!('gradeLevel' in created.json.data) && !('grade' in created.json.data));
    const stored = db.get(`testimonials/${created.json.data.id}`);
    assert.ok(!('gradeLevel' in stored) && !('grade' in stored));

    const edited = await call('PUT', '/testimonials/a', { body: testimonial({ gradeLevel: '12th Grade' }) });
    assert.equal(edited.status, 200);
    assert.ok(!('gradeLevel' in edited.json.data));
    assert.equal(db.get('testimonials/a').gradeLevel, '11th Grade');
});

withApp('GET /testimonials role filter and timeouts', listDb, async ({ call }) => {
    assert.deepEqual((await call('GET', '/testimonials?role=Student', { auth: null })).json.data.map((t) => t.id), ['c', 'a']);
    assert.equal((await call('GET', '/testimonials?role=Teacher', { auth: null })).status, 400);
});

withApp('GET /testimonials times out as 503', () => new FakeDb({}, { hang: true }), async ({ call }) => {
    assert.equal((await call('GET', '/testimonials', { auth: null })).status, 503);
});

// ---- numeric ids: RTDB returns arrays for integer-like keys; data must never be dropped ----

const numericDb = (opts) => new FakeDb({
    programs: {
        1: { title: 'One', description: 'd', order: 0, tab: 'school-subjects', layout: 'stack', theme: 'blue', icon: 'star', ctaLabel: 'Go', updatedAt: 'u1', createdAt: 'c', groups: [{ id: 'g', name: 'G', items: [{ id: 'i', title: 'I' }] }] },
        2: { title: 'Two', description: 'd', order: 1, tab: 'school-subjects', layout: 'stack', theme: 'blue', icon: 'star', ctaLabel: 'Go', updatedAt: 'u2', createdAt: 'c' }
    }
}, opts);

test('the fake returns arrays for integer-like keys, like RTDB', async () => {
    const snap = await numericDb().ref('programs').once('value');
    assert.ok(Array.isArray(snap.val()));
    assert.equal(snap.val()[0], null);
    assert.ok(!Array.isArray((await seeded().ref('programs').once('value')).val()));
});

withApp('numeric ids: reads list them', () => numericDb(), async ({ call }) => {
    const r = await call('GET', '/programs', { auth: null });
    assert.deepEqual(r.json.data.map((p) => p.id), ['1', '2']);
});

for (const stale of [false, true]) {
    const label = stale ? ' (stale first read)' : '';
    withApp(`numeric ids: create keeps existing programs${label}`, () => numericDb({ staleFirstRun: stale }), async ({ call }, db) => {
        const r = await call('POST', '/programs', { body: body() });
        assert.equal(r.status, 201);
        assert.equal(r.json.data.order, 2);
        assert.deepEqual(Object.keys(db.get('programs')).sort(), ['1', '2', 'science-lab']);
        assert.equal(db.get('programs/1/title'), 'One');
        assert.equal((await call('POST', '/programs', { body: { ...body({ title: 'Other' }), id: 'x1' } })).status, 201);
        assert.equal((await call('POST', '/programs', { body: body({ title: 'two' }) })).status, 409);
        assert.equal(Object.keys(db.get('programs')).length, 4);
    });

    withApp(`numeric ids: update keeps the others${label}`, () => numericDb({ staleFirstRun: stale }), async ({ call }, db) => {
        const cur = (await call('GET', '/admin/programs')).json.data.find((p) => p.id === '1');
        const r = await call('PUT', '/programs/1', { body: { ...cur, subtitle: 'new' } });
        assert.equal(r.status, 200);
        assert.equal(db.get('programs/1/subtitle'), 'new');
        assert.equal(db.get('programs/2/title'), 'Two');
        assert.equal(db.get('programs/1/groups/0/items/0/id'), 'i');
    });

    withApp(`numeric ids: reorder keeps the others${label}`, () => numericDb({ staleFirstRun: stale }), async ({ call }, db) => {
        const r = await call('PUT', '/programs/order', { body: { ids: ['2', '1'] } });
        assert.equal(r.status, 200);
        assert.deepEqual(r.json.data.map((p) => p.id), ['2', '1']);
        assert.equal(db.get('programs/1/title'), 'One');
        assert.equal(db.get('programs/2/order'), 0);
    });

    withApp(`numeric ids: delete keeps the others${label}`, () => numericDb({ staleFirstRun: stale }), async ({ call }, db) => {
        assert.equal((await call('DELETE', '/programs/1')).status, 200);
        assert.deepEqual(Object.keys(db.get('programs')), ['2']);
        assert.equal(db.get('programs/2/title'), 'Two');
    });
}

withApp('a programs node that is not an object or array is never overwritten', () => new FakeDb({ programs: 'junk' }), async ({ call }, db) => {
    const writes = db.writes;
    assert.equal((await call('POST', '/programs', { body: body() })).status, 500);
    assert.equal((await call('PUT', '/programs/order', { body: { ids: [] } })).status, 500);
    assert.equal((await call('PUT', '/programs/x', { body: { ...body(), updatedAt: '' } })).status, 500);
    assert.equal((await call('DELETE', '/programs/x')).status, 500);
    assert.equal(db.get('programs'), 'junk');
    assert.equal(db.writes, writes);
});

withApp('generated ids start with a letter', () => seeded(), async ({ call }) => {
    const r = await call('POST', '/programs', { body: body({ title: '2026 Bootcamp', groups: [{ name: '1st Year', items: [{ title: '101 Intro' }] }] }) });
    assert.equal(r.status, 201);
    assert.equal(r.json.data.id, 'program-2026-bootcamp');
    assert.equal(r.json.data.groups[0].id, 'group-1st-year');
    assert.equal(r.json.data.groups[0].items[0].id, 'item-101-intro');
    for (const id of ['1', '2026', '9-lives']) assert.equal((await call('POST', '/programs', { body: { ...body({ title: `T${id}` }), id } })).status, 400, id);
});

// ---- /programs/sat-prep is not a program ----

const satRecord = () => buildSatRecord('2026-01-01T00:00:00.000Z').record;
const satJson = (db) => JSON.stringify(db.get('programs/sat-prep'));

for (const staleFirstRun of [false, true]) {
    test(`program reads skip sat-prep and writes keep it byte-identical (staleFirstRun: ${staleFirstRun})`, async () => {
        const db = new FakeDb({ programs: { ...buildSeedRecords('2026-01-01T00:00:00.000Z').records, 'sat-prep': satRecord() } }, { staleFirstRun });
        const before = satJson(db);
        const app = await startApp(db);
        const { call } = app;
        try {
            const ids = async (path) => (await call('GET', path)).json.data.map((p) => p.id);
            const seedIds = ['high-school', 'middle-school', 'college-application'];
            assert.deepEqual(await ids('/programs'), seedIds);
            assert.deepEqual(await ids('/admin/programs'), seedIds);
            assert.equal((await readValidTags(db, withTimeout)).has('sat-prep'), false);

            const created = await call('POST', '/programs', { body: body() });
            assert.equal(created.status, 201);
            assert.equal(created.json.data.order, 3);
            assert.equal(satJson(db), before);

            const { id, updatedAt } = created.json.data;
            assert.equal((await call('PUT', `/programs/${id}`, { body: body({ title: 'Lab 2', updatedAt }) })).status, 200);
            assert.equal(satJson(db), before);

            assert.equal((await call('PUT', '/programs/order', { body: { ids: [...seedIds, id, 'sat-prep'] } })).status, 409);
            const reordered = await call('PUT', '/programs/order', { body: { ids: [id, ...seedIds] } });
            assert.equal(reordered.status, 200);
            assert.deepEqual(reordered.json.data.map((p) => p.id), [id, ...seedIds]);
            assert.equal(satJson(db), before);

            // It can be neither created, edited nor deleted as a program.
            assert.equal((await call('POST', '/programs', { body: body({ id: 'sat-prep', title: 'Nope' }) })).status, 400);
            assert.equal((await call('PUT', '/programs/sat-prep', { body: body({ updatedAt: satRecord().updatedAt }) })).status, 404);
            assert.equal((await call('DELETE', '/programs/sat-prep')).status, 404);
            assert.equal(satJson(db), before);

            for (const programId of [id, ...seedIds]) {
                assert.equal((await call('DELETE', `/programs/${programId}`)).status, 200);
                assert.equal(satJson(db), before);
            }
            assert.deepEqual(Object.keys(db.get('programs')), ['sat-prep']);
            assert.deepEqual(await ids('/admin/programs'), []);
            assert.equal((await call('PUT', '/programs/order', { body: { ids: [] } })).status, 200);
            assert.equal((await call('POST', '/programs', { body: body() })).status, 201);
            assert.equal(satJson(db), before);
        } finally {
            await app.close();
        }
    });
}
