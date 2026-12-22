const test = require('node:test');
const assert = require('node:assert/strict');
const { migrateSatPrep } = require('../scripts/migrateSatPrep');
const { buildSeedRecord } = require('../src/data/satPrepSeed');
const { normalizeSatPrep } = require('../src/validation/satPrepValidation');
const { FakeDb } = require('./helpers/fakeDb');

const T0 = '2026-01-01T00:00:00.000Z';
const record = () => buildSeedRecord(T0).record;
const run = async (db, dryRun = false) => {
    const lines = [];
    const code = await migrateSatPrep({ dryRun, db, log: (l) => lines.push(l) });
    return { code, text: lines.join('\n') };
};

test('copies to /programs/sat-prep, removes /satPrep and keeps the programs', async () => {
    for (const staleFirstRun of [false, true]) {
        const db = new FakeDb({ satPrep: record(), programs: { other: { title: 'Other' } } }, { staleFirstRun });
        const { code, text } = await run(db);
        assert.equal(code, 0);
        assert.match(text, /Moved/);
        assert.equal(db.get('satPrep'), null);
        assert.deepEqual(db.get('programs/other'), { title: 'Other' });
        const stored = (await db.ref('programs/sat-prep').once('value')).val();
        assert.deepEqual(normalizeSatPrep(stored), record());
    }
});

test('does nothing when both exist', async () => {
    const db = new FakeDb({ satPrep: record(), programs: { 'sat-prep': { title: 'Newer' } } });
    const { code, text } = await run(db);
    assert.equal(code, 0);
    assert.match(text, /Both/);
    assert.equal(db.writes, 0);
});

test('does nothing when /satPrep is absent', async () => {
    const db = new FakeDb({});
    const { code, text } = await run(db);
    assert.equal(code, 0);
    assert.match(text, /nothing to migrate/);
    assert.equal(db.writes, 0);
});

test('dry run writes nothing', async () => {
    const db = new FakeDb({ satPrep: record() });
    const { code, text } = await run(db, true);
    assert.equal(code, 0);
    assert.match(text, /Dry run/);
    assert.equal(db.writes, 0);
});

test('an invalid record is left where it is', async () => {
    const db = new FakeDb({ satPrep: { title: 'Only a title' } });
    assert.equal((await run(db)).code, 1);
    assert.equal(db.writes, 0);
});
