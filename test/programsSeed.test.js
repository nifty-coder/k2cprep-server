const test = require('node:test');
const assert = require('node:assert/strict');
const { SEED_PROGRAMS, buildSeedRecords } = require('../src/data/programsSeed');
const { normalizeProgram, listProgramTags, titleKey, generateProgramId } = require('../src/validation/programValidation');
const { seedPrograms } = require('../scripts/seedPrograms');
const { FakeDb } = require('./helpers/fakeDb');

test('seed passes validation with no errors', () => {
    const { records, errors } = buildSeedRecords('2026-01-01T00:00:00.000Z');
    assert.deepEqual(errors, {});
    assert.deepEqual(Object.keys(records), ['high-school', 'middle-school', 'college-application']);
});

test('seed ids, order and structure match the spec', () => {
    const { records } = buildSeedRecords('t');
    assert.deepEqual(['high-school', 'middle-school', 'college-application'].map((id) => records[id].order), [0, 1, 2]);
    const hs = normalizeProgram('high-school', records['high-school']);
    assert.deepEqual(hs.groups.map((g) => g.id), ['math', 'science', 'computer-science']);
    assert.deepEqual(hs.groups.flatMap((g) => g.items.map((i) => i.id)),
        ['ap-calculus', 'ap-precalculus', 'ap-statistics', 'algebra-2', 'geometry', 'biology', 'chemistry', 'physics', 'ap-csp', 'ap-csa', 'cloud-computing']);
    assert.deepEqual(hs.groups.map((g) => g.icon), ['calculator', 'flask', 'code']);
    assert.deepEqual(hs.groups.flatMap((g) => g.items).filter((i) => i.shortLabel).map((i) => [i.id, i.shortLabel]),
        [['ap-calculus', 'AP Calc AB / BC'], ['ap-csp', 'AP CSP'], ['ap-csa', 'AP CSA']]);
    assert.equal(hs.showOnHome, true);
    assert.equal(hs.layout, 'columns');
    const ms = normalizeProgram('middle-school', records['middle-school']);
    assert.deepEqual(ms.groups.map((g) => [g.id, g.name]), [['grades', '']]);
    assert.deepEqual(ms.groups[0].items.map((i) => i.id), ['math-6', 'math-7', 'math-8']);
    assert.equal(ms.layout, 'list');
    assert.equal(ms.imagePosition, 'left');
    const ca = normalizeProgram('college-application', records['college-application']);
    assert.equal(ca.tab, 'college-admissions');
    assert.deepEqual(ca.groups[0].items.map((i) => [i.id, i.icon]), [['personal-statement', 'lightbulb'], ['supplemental-essays', 'file-text'], ['holistic-polish', 'award']]);
    assert.ok(ca.panelTitle && ca.panelText);
});

test('seed titles are unique and ids are what generation would pick', () => {
    const keys = SEED_PROGRAMS.map((p) => titleKey(p.title));
    assert.equal(new Set(keys).size, keys.length);
    assert.ok(listProgramTags(normalizeProgram('middle-school', buildSeedRecords('t').records['middle-school'])).includes('middle-school/math-8'));
    assert.equal(generateProgramId('Middle School Math', []), 'middle-school-math');
});

test('seeding writes only when /programs is empty', async () => {
    const db = new FakeDb({});
    const lines = [];
    assert.equal(await seedPrograms({ dryRun: false, db, log: (l) => lines.push(l) }), 0);
    assert.deepEqual(Object.keys(db.get('programs')), ['high-school', 'middle-school', 'college-application']);
    assert.ok(lines.some((l) => l.startsWith('Wrote 3')));

    const before = JSON.stringify(db.get('programs'));
    const lines2 = [];
    assert.equal(await seedPrograms({ dryRun: false, db, log: (l) => lines2.push(l) }), 0);
    assert.equal(JSON.stringify(db.get('programs')), before);
    assert.ok(lines2.some((l) => l.includes('not empty')));
});

test('seeding never overwrites existing data, even with a stale first read', async () => {
    const db = new FakeDb({ programs: { mine: { title: 'Mine' } } }, { staleFirstRun: true });
    await seedPrograms({ dryRun: false, db });
    assert.deepEqual(Object.keys(db.get('programs')), ['mine']);
});

test('dry run does not touch the database', async () => {
    const db = new FakeDb({});
    assert.equal(await seedPrograms({ dryRun: true, db }), 0);
    assert.equal(db.writes, 0);
    assert.equal(db.get('programs'), null);
});

test('/programs holding only sat-prep counts as empty, and the record is preserved', async () => {
    for (const staleFirstRun of [false, true]) {
        const db = new FakeDb({ programs: { 'sat-prep': { title: 'SAT', plans: [{ id: 'a' }] } } }, { staleFirstRun });
        const before = JSON.stringify(db.get('programs/sat-prep'));
        const lines = [];
        assert.equal(await seedPrograms({ dryRun: false, db, log: (l) => lines.push(l) }), 0);
        assert.deepEqual(Object.keys(db.get('programs')).sort(), ['college-application', 'high-school', 'middle-school', 'sat-prep']);
        assert.equal(JSON.stringify(db.get('programs/sat-prep')), before);
        assert.ok(lines.some((l) => l.startsWith('Wrote 3')));
    }
});
