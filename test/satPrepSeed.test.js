const test = require('node:test');
const assert = require('node:assert/strict');
const { SEED_SAT_PREP, buildSeedRecord } = require('../src/data/satPrepSeed');
const { normalizeSatPrep } = require('../src/validation/satPrepValidation');
const { seedSatPrep } = require('../scripts/seedSatPrep');
const { FakeDb } = require('./helpers/fakeDb');

test('seed passes validation unchanged and matches the spec', () => {
    const { record, errors } = buildSeedRecord('t');
    assert.deepEqual(errors, {});
    const { createdAt, updatedAt, ...content } = record;
    assert.deepEqual(content, SEED_SAT_PREP);
    assert.deepEqual(record.options.map((o) => o.id), ['full', 'single']);
    assert.deepEqual(record.rows.map((r) => r.id),
        ['best-for', 'timeline', 'batch-size', 'live-classes', 'tests', 'desmos', 'reviews', 'platform', 'material']);
    assert.deepEqual(record.plans.map((p) => p.id), ['comprehensive-plus', 'comprehensive', 'accelerated', 'strategy-workshops']);
    assert.deepEqual(record.plans.filter((p) => p.highlighted), []);
    assert.equal(record.plans[1].badge, null);
    assert.ok(!JSON.stringify(record).includes('Most Popular'));
    assert.equal(record.highlights.length, 3);
    assert.equal(record.addOnsHeading, 'Additional Prep Options');
    assert.deepEqual(record.addOns.map((a) => [a.title, a.prices, a.points.length]), [
        ['1-on-1 Data-Driven Test Reviews', ['$40 / Hour'], 5],
        ['Digital SAT Practice Bundle', ['$100 for 3 Months', '$250 for 12 Months'], 4]
    ]);
    assert.deepEqual(record.addOns[0].points.slice(1, 3).map((p) => p.label), ['Fast Correct (<10 sec)', 'Slow Correct (>120 sec)']);
});

test('seeding writes only when /programs/sat-prep is absent, and survives the database round trip', async () => {
    const db = new FakeDb({});
    const lines = [];
    assert.equal(await seedSatPrep({ dryRun: false, db, now: () => new Date(0), log: (l) => lines.push(l) }), 0);
    assert.ok(lines.includes('Wrote /programs/sat-prep.'));
    assert.equal(db.get('satPrep'), null);
    const stored = (await db.ref('programs/sat-prep').once('value')).val();
    assert.deepEqual(normalizeSatPrep(stored), buildSeedRecord(new Date(0).toISOString()).record);

    const before = JSON.stringify(db.root);
    const lines2 = [];
    assert.equal(await seedSatPrep({ dryRun: false, db, log: (l) => lines2.push(l) }), 0);
    assert.equal(JSON.stringify(db.root), before);
    assert.ok(lines2.some((l) => l.includes('already exists')));
});

test('seeding never overwrites existing data, even with a stale first read', async () => {
    const db = new FakeDb({ programs: { 'sat-prep': { title: 'Mine' }, other: { title: 'Other' } } }, { staleFirstRun: true });
    await seedSatPrep({ dryRun: false, db });
    assert.deepEqual(db.get('programs'), { 'sat-prep': { title: 'Mine' }, other: { title: 'Other' } });
});

test('seeding keeps the programs next to it, and waits for the migration when /satPrep exists', async () => {
    const db = new FakeDb({ programs: { other: { title: 'Other' } } });
    await seedSatPrep({ dryRun: false, db });
    assert.deepEqual(Object.keys(db.get('programs')), ['other', 'sat-prep']);

    const legacy = new FakeDb({ satPrep: { title: 'Mine' } });
    const lines = [];
    assert.equal(await seedSatPrep({ dryRun: false, db: legacy, log: (l) => lines.push(l) }), 0);
    assert.equal(legacy.writes, 0);
    assert.ok(lines.some((l) => l.includes('migrate:sat')));
});

test('dry run does not touch the database', async () => {
    const db = new FakeDb({});
    assert.equal(await seedSatPrep({ dryRun: true, db }), 0);
    assert.equal(db.writes, 0);
});
