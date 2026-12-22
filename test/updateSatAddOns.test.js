const test = require('node:test');
const assert = require('node:assert/strict');
const { updateSatAddOns } = require('../scripts/updateSatAddOns');
const { SEED_SAT_PREP, buildSeedRecord } = require('../src/data/satPrepSeed');
const { normalizeSatPrep } = require('../src/validation/satPrepValidation');
const { FakeDb } = require('./helpers/fakeDb');

const T0 = '2026-01-01T00:00:00.000Z';
const oldRecord = () => ({
    ...buildSeedRecord(T0).record,
    title: 'Edited by an admin',
    addOnsHeading: 'Old heading',
    addOns: [{ title: 'Old add-on', price: '$1', description: '' }]
});
const seeded = (record = oldRecord(), options) => new FakeDb({ programs: { 'sat-prep': record, other: { title: 'Other' } } }, options);
const run = async (db, { dryRun = false, now = () => new Date('2026-02-01T00:00:00.000Z') } = {}) => {
    const lines = [];
    const code = await updateSatAddOns({ dryRun, db, now, log: (l) => lines.push(l) });
    return { code, text: lines.join('\n') };
};
const read = async (db) => (await db.ref('programs/sat-prep').once('value')).val();

test('replaces only the add-ons, their heading and updatedAt', async () => {
    for (const staleFirstRun of [false, true]) {
        const db = seeded(oldRecord(), { staleFirstRun });
        const before = normalizeSatPrep(await read(db));
        const { code, text } = await run(db);
        assert.equal(code, 0);
        assert.match(text, /Old add-ons: Old add-on\n/);
        assert.match(text, /New add-ons: 1-on-1 Data-Driven Test Reviews \| Digital SAT Practice Bundle/);
        assert.deepEqual(normalizeSatPrep(await read(db)), {
            ...before,
            addOnsHeading: SEED_SAT_PREP.addOnsHeading,
            addOns: SEED_SAT_PREP.addOns,
            updatedAt: '2026-02-01T00:00:00.000Z'
        });
        assert.deepEqual(db.get('programs/other'), { title: 'Other' });
    }
});

test('updatedAt always moves forward', async () => {
    const db = seeded();
    assert.equal((await run(db, { now: () => new Date(0) })).code, 0);
    assert.equal((await read(db)).updatedAt, '2026-01-01T00:00:00.001Z');
});

test('dry run writes nothing', async () => {
    const db = seeded();
    const { code, text } = await run(db, { dryRun: true });
    assert.equal(code, 0);
    assert.match(text, /Dry run/);
    assert.equal(db.writes, 0);
});

test('a missing record is not created', async () => {
    const db = new FakeDb({});
    const { code, text } = await run(db);
    assert.equal(code, 1);
    assert.match(text, /does not exist/);
    assert.equal(db.writes, 0);
});

test('nothing is written when the result would be invalid', async () => {
    for (const record of [{ ...oldRecord(), title: '' }, 'junk']) {
        const db = seeded(record);
        const { code, text } = await run(db);
        assert.equal(code, 1);
        assert.match(text, /nothing was changed/);
        assert.equal(db.writes, 0);
    }
});
