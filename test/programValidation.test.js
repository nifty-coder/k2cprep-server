const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../src/validation/programValidation');
const { validateProgram, LIMITS } = V;

const valid = () => ({
    title: '  Science Lab ',
    description: 'Hands-on science.',
    tab: 'school-subjects',
    layout: 'columns',
    theme: 'green',
    icon: 'flask',
    ctaLabel: 'Enquire',
    groups: [{ name: 'Physics', items: [{ title: 'Mechanics' }, { title: 'Mechanics' }] }]
});

test('valid program is normalized with defaults and generated ids', () => {
    const { value, errors } = validateProgram(valid());
    assert.deepEqual(errors, {});
    assert.equal(value.title, 'Science Lab');
    assert.equal(value.subtitle, '');
    assert.equal(value.isVisible, true);
    assert.equal(value.showOnHome, false);
    assert.equal(value.image, null);
    assert.equal(value.imagePosition, 'right');
    assert.equal(value.groups[0].id, 'physics');
    assert.deepEqual(value.groups[0].items.map((i) => i.id), ['mechanics', 'mechanics-2']);
    assert.equal(value.groups[0].icon, null);
    assert.equal(value.groups[0].items[0].shortLabel, '');
});

for (const field of ['title', 'description', 'tab', 'layout', 'theme', 'icon', 'ctaLabel', 'groups']) {
    test(`missing ${field}`, () => {
        const b = valid();
        delete b[field];
        assert.ok(validateProgram(b).errors[field]);
    });
}

test('string limits (at the limit passes, over fails)', () => {
    const cases = [['title', 80], ['subtitle', 160], ['description', 1000], ['panelTitle', 120], ['panelText', 500], ['ctaLabel', 60]];
    for (const [f, max] of cases) {
        assert.deepEqual(validateProgram({ ...valid(), [f]: 'x'.repeat(max) }).errors, {}, f);
        assert.ok(validateProgram({ ...valid(), [f]: 'x'.repeat(max + 1) }).errors[f], f);
    }
    const g = (over, n) => ({ ...valid(), groups: [{ name: 'n', items: [over(n)] }] });
    assert.ok(validateProgram(g((n) => ({ title: 'x'.repeat(n) }), 101)).errors['groups.0.items.0.title']);
    assert.deepEqual(validateProgram(g((n) => ({ title: 'x'.repeat(n) }), 100)).errors, {});
    assert.ok(validateProgram(g((n) => ({ title: 't', description: 'x'.repeat(n) }), 301)).errors['groups.0.items.0.description']);
    assert.ok(validateProgram(g((n) => ({ title: 't', shortLabel: 'x'.repeat(n) }), 41)).errors['groups.0.items.0.shortLabel']);
    assert.ok(validateProgram({ ...valid(), groups: [{ name: 'x'.repeat(61), items: [] }] }).errors['groups.0.name']);
});

test('blank required strings and control characters', () => {
    assert.ok(validateProgram({ ...valid(), title: '   ' }).errors.title);
    assert.ok(validateProgram({ ...valid(), description: 'a\u0000b' }).errors.description);
    assert.deepEqual(validateProgram({ ...valid(), description: 'line one\nline two\ttabbed' }).errors, {});
});

test('reserved titles are rejected ignoring case and spacing', () => {
    for (const t of ['SAT Prep', 'sat', ' Other  /  Unsure ', 'sat PREP']) {
        assert.ok(validateProgram({ ...valid(), title: t }).errors.title, t);
    }
});

test('enums: bad tab, layout, theme, icon, imagePosition', () => {
    for (const [f, v] of [['tab', 'sat'], ['layout', 'grid'], ['theme', 'pink'], ['icon', 'rocket'], ['imagePosition', 'center'], ['tab', 5], ['icon', null]]) {
        assert.ok(validateProgram({ ...valid(), [f]: v }).errors[f], `${f}=${v}`);
    }
    for (const t of V.TABS) assert.deepEqual(validateProgram({ ...valid(), tab: t }).errors, {});
    for (const i of V.ICONS) assert.deepEqual(validateProgram({ ...valid(), icon: i }).errors, {});
});

test('booleans must be booleans', () => {
    assert.ok(validateProgram({ ...valid(), isVisible: 'yes' }).errors.isVisible);
    assert.ok(validateProgram({ ...valid(), showOnHome: 1 }).errors.showOnHome);
    assert.equal(validateProgram({ ...valid(), isVisible: false }).value.isVisible, false);
    assert.equal(validateProgram({ ...valid(), showOnHome: true }).value.showOnHome, true);
});

test('images: library keys, https URLs, null; everything else rejected', () => {
    for (const k of V.IMAGE_KEYS) assert.equal(validateProgram({ ...valid(), image: k }).value.image, k);
    assert.equal(validateProgram({ ...valid(), image: 'https://example.com/a.png' }).value.image, 'https://example.com/a.png');
    assert.equal(validateProgram({ ...valid(), image: '' }).value.image, null);
    assert.equal(validateProgram({ ...valid(), image: null }).value.image, null);
    const bad = ['javascript:alert(1)', 'http://example.com/a.png', 'data:image/png;base64,AAAA', 'ftp://x.com/a', 'https://', 'not a url',
        'https://user:pw@example.com/a.png', 'https://exa mple.com', 'unknown-key', 42, {}, [], 'https://example.com/' + 'a'.repeat(2000)];
    for (const u of bad) assert.ok(validateProgram({ ...valid(), image: u }).errors.image, String(u).slice(0, 30));
    assert.deepEqual(validateProgram({ ...valid(), image: 'https://e.com/' + 'a'.repeat(1986) }).errors, {});
});

test('groups: counts and shapes', () => {
    assert.ok(validateProgram({ ...valid(), groups: [] }).errors.groups);
    assert.ok(validateProgram({ ...valid(), groups: 'x' }).errors.groups);
    assert.ok(validateProgram({ ...valid(), groups: { 0: {} } }).errors.groups);
    const nine = Array.from({ length: 9 }, (_, i) => ({ name: `G${i}`, items: [] }));
    assert.ok(validateProgram({ ...valid(), groups: nine }).errors.groups);
    assert.deepEqual(validateProgram({ ...valid(), groups: nine.slice(0, 8) }).errors, {});
    assert.ok(validateProgram({ ...valid(), groups: [null] }).errors['groups.0']);
    assert.ok(validateProgram({ ...valid(), groups: [[]] }).errors['groups.0']);
    assert.ok(validateProgram({ ...valid(), groups: [{ items: 'x' }] }).errors['groups.0.items']);
    const items = (n) => Array.from({ length: n }, (_, i) => ({ title: `Item ${i}` }));
    assert.ok(validateProgram({ ...valid(), groups: [{ items: items(31) }] }).errors['groups.0.items']);
    assert.deepEqual(validateProgram({ ...valid(), groups: [{ items: items(30) }] }).errors, {});
    assert.ok(validateProgram({ ...valid(), groups: [{ items: [7] }] }).errors['groups.0.items.0']);
    assert.deepEqual(validateProgram({ ...valid(), groups: [{ name: '' }] }).errors, {});
});

test('error paths are keyed like groups.0.items.2.title', () => {
    const b = valid();
    b.groups = [{ name: 'A', items: [{ title: 'ok' }, { title: 'ok2' }, { title: '' }] }];
    assert.ok(validateProgram(b).errors['groups.0.items.2.title']);
});

test('ids sent by the client are kept; bad and duplicate ids are errors', () => {
    const b = valid();
    b.groups = [{ id: 'my-group', name: 'Renamed Group', items: [{ id: 'keep-me', title: 'Totally New Title' }, { title: 'Keep Me' }] }];
    const { value } = validateProgram(b);
    assert.equal(value.groups[0].id, 'my-group');
    assert.deepEqual(value.groups[0].items.map((i) => i.id), ['keep-me', 'keep-me-2']);

    for (const id of ['Bad Id', 'UPPER', '-x', 'x-', 'a--b', 'a/b', '__proto__', 'x'.repeat(61), 5, {}]) {
        const c = valid();
        c.groups = [{ id, name: 'g', items: [{ id, title: 't' }] }];
        const e = validateProgram(c).errors;
        assert.ok(e['groups.0.id'] && e['groups.0.items.0.id'], String(id));
    }
    const dupG = valid();
    dupG.groups = [{ id: 'a', items: [] }, { id: 'a', items: [] }];
    assert.ok(validateProgram(dupG).errors['groups.1.id']);
    const dupI = valid();
    dupI.groups = [{ id: 'a', items: [{ id: 'z', title: 'x' }] }, { id: 'b', items: [{ id: 'z', title: 'y' }] }];
    assert.ok(validateProgram(dupI).errors['groups.1.items.0.id']);
});

test('generated ids avoid ids the client sent later in the list', () => {
    const b = valid();
    b.groups = [{ name: 'A', items: [{ title: 'Algebra' }, { id: 'algebra', title: 'Other' }] }];
    const { value } = validateProgram(b);
    assert.deepEqual(value.groups[0].items.map((i) => i.id), ['algebra-2', 'algebra']);
});

test('ids are stable when titles change on a round trip', () => {
    const first = validateProgram(valid()).value;
    const renamed = JSON.parse(JSON.stringify(first));
    renamed.title = 'Different';
    renamed.groups[0].name = 'Totally Different';
    renamed.groups[0].items[0].title = 'Renamed';
    const second = validateProgram(renamed).value;
    assert.equal(second.groups[0].id, first.groups[0].id);
    assert.deepEqual(second.groups[0].items.map((i) => i.id), first.groups[0].items.map((i) => i.id));
});

test('hostile input: __proto__, arrays, wrong types, unknown fields', () => {
    const hostile = JSON.parse('{"__proto__":{"polluted":true},"title":"T","description":"D","tab":"school-subjects","layout":"list","theme":"red","icon":"star","ctaLabel":"Go","groups":[{"__proto__":{"x":1},"name":"G","items":[{"title":"I","__proto__":{"y":1},"constructor":{"prototype":{"z":1}}}]}],"order":99,"createdAt":"x","updatedAt":"y","id":"zzz","admin":true}');
    const { value, errors } = validateProgram(hostile);
    assert.deepEqual(errors, {});
    assert.equal({}.polluted, undefined);
    assert.equal(Object.getPrototypeOf(value), Object.prototype);
    for (const k of ['order', 'createdAt', 'updatedAt', 'id', 'admin', 'polluted']) assert.equal(k in value, false, k);
    assert.deepEqual(Object.keys(value.groups[0].items[0]).sort(), ['description', 'icon', 'id', 'shortLabel', 'title']);
    for (const b of [undefined, null, 'str', 5, [], true]) {
        const r = validateProgram(b);
        assert.ok(r.errors.body);
        assert.equal(r.value, null);
    }
    for (const t of [['x'], { a: 1 }, 5, true]) assert.ok(validateProgram({ ...valid(), title: t }).errors.title);
});

test('slugify and unique slugs', () => {
    assert.equal(V.slugify('AP Calculus AB / BC'), 'ap-calculus-ab-bc');
    assert.equal(V.slugify('  Café  Crème!! '), 'cafe-creme');
    assert.equal(V.slugify('日本語', 'program'), 'program');
    assert.equal(V.slugify('', 'x'), 'x');
    assert.equal(V.slugify(null, 'x'), 'x');
    const long = V.slugify('word '.repeat(40));
    assert.ok(long.length <= 60 && !long.endsWith('-'));
    assert.ok(V.isValidSlug(long));
    assert.equal(V.uniqueSlug('a', new Set(['a', 'a-2'])), 'a-3');
    const base = 'a'.repeat(60);
    const u = V.uniqueSlug(base, new Set([base]));
    assert.ok(u.length <= 60 && u.endsWith('-2'));
});

test('program ids: generation, reserved, collisions', () => {
    assert.equal(V.generateProgramId('Science Lab', []), 'science-lab');
    assert.equal(V.generateProgramId('Science Lab', ['science-lab']), 'science-lab-2');
    assert.equal(V.generateProgramId('Science Lab', ['science-lab', 'science-lab-2']), 'science-lab-3');
    for (const r of ['sat', 'order', 'sat-prep', 'school-subjects', 'math-tutoring', 'computer-science', 'college-admissions']) {
        assert.ok(V.programIdError(r), r);
        assert.equal(V.generateProgramId(r, []), `${r}-2`);
    }
    assert.equal(V.programIdError('fine-id'), null);
    for (const bad of ['', 'Bad', 'a_b', 'a b', 'x'.repeat(61), 5, null, '__proto__', 'a/b']) assert.ok(V.programIdError(bad), String(bad));
});

test('normalizeProgram: malformed stored records never throw and return the full shape', () => {
    const shape = Object.keys(V.normalizeProgram('x', {})).sort();
    for (const raw of [undefined, null, 'str', 5, [], {}, { groups: 'x' }, { groups: [null, 5, 'a'] }, { groups: { 0: { items: { 1: { title: 5 } } } } },
        { title: 5, tab: 'zzz', icon: {}, image: 'http://x.com', isVisible: 'no', order: 'a', groups: [{ items: [{ id: '__proto__' }] }] }]) {
        const p = V.normalizeProgram('x', raw);
        assert.deepEqual(Object.keys(p).sort(), shape);
        assert.ok(Array.isArray(p.groups));
    }
    const p = V.normalizeProgram('x', { title: 5, tab: 'zzz', icon: 'nope', image: 'http://x.com', isVisible: 'no', showOnHome: 'yes' });
    assert.equal(p.title, '');
    assert.equal(p.tab, 'school-subjects');
    assert.equal(p.image, null);
    assert.equal(p.isVisible, true);
    assert.equal(p.showOnHome, false);
    assert.equal(p.groups.length, 0);
});

test('normalizeProgram: RTDB-shaped data (objects for arrays, missing nulls and empty arrays)', () => {
    const p = V.normalizeProgram('hs', {
        title: 'T', order: 2,
        groups: { 0: { id: 'a', name: 'A', items: { 0: { id: 'i1', title: 'One' }, 2: { id: 'i3', title: 'Three' } } }, 1: { id: 'b', name: 'B' } }
    });
    assert.deepEqual(p.groups.map((g) => g.id), ['a', 'b']);
    assert.deepEqual(p.groups[0].items.map((i) => i.id), ['i1', 'i3']);
    assert.deepEqual(p.groups[1].items, []);
    assert.equal(p.groups[0].items[0].icon, null);
    assert.equal(p.groups[0].items[0].description, '');
    assert.equal(p.order, 2);
});

test('normalizeProgram: duplicate and invalid stored ids are repaired deterministically', () => {
    const raw = { groups: [{ id: 'g', name: 'G', items: [{ id: 'dup', title: 'A' }, { id: 'dup', title: 'B' }, { title: 'Needs Id' }, { id: 'BAD ID', title: 'Needs Id' }] }, { id: 'g', name: 'G' }] };
    const a = V.normalizeProgram('x', raw);
    const b = V.normalizeProgram('x', raw);
    assert.deepEqual(a, b);
    const ids = a.groups[0].items.map((i) => i.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(ids[0], 'dup');
    assert.equal(new Set(a.groups.map((g) => g.id)).size, 2);
});

test('normalizeProgramMap skips junk entries and sorts by order then id', () => {
    const list = V.normalizeProgramMap({ b: { order: 1 }, a: { order: 1 }, c: { order: 0 }, d: 'junk', 'Bad Key': { order: 0 }, e: { } });
    assert.deepEqual(list.map((p) => p.id), ['c', 'a', 'b', 'e']);
    assert.deepEqual(V.normalizeProgramMap(null), []);
    assert.deepEqual(V.normalizeProgramMap('x'), []);
});

test('tags: listing, valid set, hidden programs included', () => {
    const p = V.normalizeProgram('hs', { isVisible: false, groups: [{ id: 'g', items: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] }] });
    assert.deepEqual(V.listProgramTags(p), ['hs', 'hs/a', 'hs/b']);
    const set = V.buildValidTags([p]);
    assert.ok(set.has('sat') && set.has('hs') && set.has('hs/b'));
    assert.ok(!set.has('hs/c') && !set.has('other'));
    assert.deepEqual([...V.buildValidTags([])], ['sat']);
});

test('limits export matches the spec', () => {
    assert.equal(LIMITS.groups, 8);
    assert.equal(LIMITS.items, 30);
});

test('ids must start with a letter when generated or chosen; stored ones are still accepted', () => {
    assert.equal(V.generateProgramId('2026 Bootcamp', []), 'program-2026-bootcamp');
    assert.equal(V.generateProgramId('2026 Bootcamp', ['program-2026-bootcamp']), 'program-2026-bootcamp-2');
    assert.equal(V.slugify('2026', 'x', 'item'), 'item-2026');
    assert.ok(V.generateProgramId('9'.repeat(100), []).length <= 60);
    for (const bad of ['1', '2026', '9-lives']) assert.ok(V.programIdError(bad), bad);
    assert.equal(V.programIdError('a1'), null);
    const b = valid();
    b.groups = [{ name: '2nd Group', items: [{ title: '3 Items' }] }];
    const v = validateProgram(b).value;
    assert.equal(v.groups[0].id, 'group-2nd-group');
    assert.equal(v.groups[0].items[0].id, 'item-3-items');
    b.groups = [{ id: '1', items: [{ id: '2', title: 'x' }] }];
    assert.deepEqual(validateProgram(b).errors, {});
    assert.equal(V.normalizeProgram('1', { groups: [{ id: '1', items: [{ id: '2', title: 'x' }] }] }).groups[0].id, '1');
});

test('asNode converts arrays by index, skipping holes, and flags non-nodes', () => {
    assert.deepEqual(V.asNode([null, { a: 1 }, undefined, { b: 2 }]), { 1: { a: 1 }, 3: { b: 2 } });
    assert.equal(V.asNode(null), null);
    assert.equal(V.asNode(undefined), null);
    assert.deepEqual(V.asNode({ x: 1 }), { x: 1 });
    for (const bad of ['s', 5, true]) assert.equal(V.asNode(bad), undefined);
    assert.deepEqual(V.normalizeProgramMap([null, { title: 'A', order: 0 }]).map((p) => p.id), ['1']);
});
