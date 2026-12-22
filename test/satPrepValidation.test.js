const test = require('node:test');
const assert = require('node:assert/strict');
const { SAT_ICONS, validateSatPrep, normalizeSatPrep } = require('../src/validation/satPrepValidation');
const { SEED_SAT_PREP } = require('../src/data/satPrepSeed');

const body = () => structuredClone(SEED_SAT_PREP);
const errorsFor = (mutate) => {
    const b = body();
    mutate(b);
    const { value, errors } = validateSatPrep(b);
    if (Object.keys(errors).length) assert.equal(value, null);
    return Object.keys(errors);
};

test('icon list is exactly the client registry keys', () => {
    assert.deepEqual(SAT_ICONS, [
        'book-open', 'graduation-cap', 'file-text', 'calculator', 'flask', 'code',
        'lightbulb', 'award', 'brain', 'target', 'users', 'star'
    ]);
    for (const icon of [...SAT_ICONS, null]) assert.deepEqual(errorsFor((b) => { b.highlights[0].icon = icon; }), []);
    assert.deepEqual(errorsFor((b) => { b.highlights[0].icon = 'rocket'; }), ['highlights.0.icon']);
});

test('error paths for bad input', () => {
    const cases = [
        ['title', (b) => { b.title = '  '; }],
        ['title', (b) => { b.title = 'x'.repeat(101); }],
        ['subtitle', (b) => { b.subtitle = 'a\u0000b'; }],
        ['options', (b) => { b.options = []; }],
        ['rows', (b) => { b.rows = []; }],
        ['plans', (b) => { b.plans = []; }],
        ['highlights', (b) => { b.highlights = Array(7).fill(b.highlights[0]); }],
        ['options.1.name', (b) => { b.options[1].name = ''; }],
        ['rows.1.id', (b) => { b.rows[1].id = 'Bad Slug'; b.plans.forEach((p) => { for (const v of Object.values(p.values)) delete v.cells.timeline; }); }],
        ['rows.1.id', (b) => { b.rows[1].id = b.rows[0].id; }],
        ['plans.1.id', (b) => { b.plans[1].id = b.plans[0].id; }],
        ['plans.1.id', (b) => { b.plans[1].id = '1abc'; }],
        ['plans.1.name', (b) => { b.plans[1].name = ' comprehensive PLUS '; }],
        ['plans.2.badge.text', (b) => { b.plans[2].badge.text = ''; }],
        ['plans.2.badge.color', (b) => { b.plans[2].badge.color = 'pink'; }],
        ['plans.0.highlighted', (b) => { b.plans[0].highlighted = 'yes'; }],
        ['plans.3.highlighted', (b) => { b.plans[1].highlighted = true; b.plans[3].highlighted = true; }],
        ['plans.0.ctaLabel', (b) => { delete b.plans[0].ctaLabel; }],
        ['plans.0.values.single', (b) => { delete b.plans[0].values.single; }],
        ['plans.0.values.full.price', (b) => { b.plans[0].values.full.price = 'x'.repeat(31); }],
        ['plans.0.values.full.cells.best-for', (b) => { b.plans[0].values.full.cells['best-for'] = ['a', 'b', 'c', 'd']; }],
        ['plans.0.values.full.cells.best-for', (b) => { b.plans[0].values.full.cells['best-for'] = ['']; }],
        ['plans.0.values.full.cells.best-for', (b) => { b.plans[0].values.full.cells['best-for'] = 'text'; }],
        ['premium.priceText', (b) => { b.premium.priceText = ''; }],
        ['premium.isVisible', (b) => { b.premium.isVisible = 'no'; }],
        ['addOns.0.title', (b) => { b.addOns[0].title = ''; }],
        ['addOns.0.description', (b) => { b.addOns[0].description = 'x'.repeat(301); }],
        ['addOns', (b) => { b.addOns = Array(7).fill(b.addOns[0]); }],
        ['addOns.1.prices', (b) => { delete b.addOns[1].prices; }],
        ['addOns.1.prices', (b) => { b.addOns[1].prices = []; }],
        ['addOns.1.prices', (b) => { b.addOns[1].prices = '$1'; }],
        ['addOns.1.prices', (b) => { b.addOns[1].prices = Array(5).fill('$1'); }],
        ['addOns.1.prices.0', (b) => { b.addOns[1].prices[0] = ' '; }],
        ['addOns.1.prices.1', (b) => { b.addOns[1].prices[1] = 'x'.repeat(41); }],
        ['addOns.0.points', (b) => { b.addOns[0].points = Array(9).fill(b.addOns[0].points[0]); }],
        ['addOns.0.points', (b) => { b.addOns[0].points = 'text'; }],
        ['addOns.0.points.1', (b) => { b.addOns[0].points[1] = 'text'; }],
        ['addOns.0.points.1.label', (b) => { b.addOns[0].points[1].label = 'x'.repeat(61); }],
        ['addOns.0.points.2.text', (b) => { b.addOns[0].points[2].text = ''; }],
        ['addOns.0.points.2.text', (b) => { b.addOns[0].points[2].text = 'x'.repeat(201); }]
    ];
    for (const [path, mutate] of cases) assert.deepEqual(errorsFor(mutate), [path], path);
    assert.ok(errorsFor((b) => { b.options[1].id = 'full'; }).includes('options.1.id'));
    assert.deepEqual(Object.keys(validateSatPrep([]).errors), ['body']);
});

test('add-ons accept the limits, and label, description and points are optional', () => {
    const b = body();
    b.addOns = Array(6).fill({
        title: 'x'.repeat(80), prices: Array(4).fill('x'.repeat(40)), description: 'x'.repeat(300),
        points: Array(8).fill({ label: 'x'.repeat(60), text: 'x'.repeat(200) })
    });
    assert.deepEqual(validateSatPrep(b).errors, {});
    b.addOns = [{ title: ' T ', prices: [' $1 '] }, { title: 'U', prices: ['$2'], points: [{ text: ' only text ' }] }];
    assert.deepEqual(validateSatPrep(b).value.addOns, [
        { title: 'T', prices: ['$1'], description: '', points: [] },
        { title: 'U', prices: ['$2'], description: '', points: [{ label: '', text: 'only text' }] }
    ]);
});

test('a legacy add-on price becomes prices only when prices is absent', () => {
    const b = body();
    b.addOns = [{ title: 'Old', price: '$40' }, { title: 'New', price: '$1', prices: ['$2'] }];
    const { value, errors } = validateSatPrep(b);
    assert.deepEqual(errors, {});
    assert.deepEqual(value.addOns.map((a) => a.prices), [['$40'], ['$2']]);
    assert.equal(value.addOns.some((a) => 'price' in a), false);
    assert.deepEqual(errorsFor((x) => { x.addOns = [{ title: 'Old', price: '' }]; }), ['addOns.0.prices.0']);

    const read = normalizeSatPrep({ addOns: [{ title: 'Old', price: '$40' }, { title: 'None', price: '' }] });
    assert.deepEqual(read.addOns, [
        { title: 'Old', prices: ['$40'], description: '', points: [] },
        { title: 'None', prices: [], description: '', points: [] }
    ]);
});

test('strings are trimmed, unknown fields and orphan cells are dropped, missing cells are []', () => {
    const b = body();
    b.title = '  Title  ';
    b.extra = 1;
    b.createdAt = 'mine';
    b.plans[0].extra = 1;
    b.plans[0].values.other = { price: '1', cells: {} };
    b.plans[0].values.full.cells.removed = ['x'.repeat(999)];
    b.plans[0].values.full.price = '';
    delete b.plans[0].values.full.cells.timeline;
    const { value, errors } = validateSatPrep(b);
    assert.deepEqual(errors, {});
    assert.equal(value.title, 'Title');
    assert.equal('extra' in value || 'createdAt' in value || 'extra' in value.plans[0], false);
    assert.deepEqual(Object.keys(value.plans[0].values), ['full', 'single']);
    assert.equal('removed' in value.plans[0].values.full.cells, false);
    assert.deepEqual(value.plans[0].values.full.cells.timeline, []);
    assert.equal(value.plans[0].values.full.price, '');
});

test('ids that spell Object.prototype members only read own keys', () => {
    const b = body();
    b.rows.push({ id: 'constructor', label: 'C' });
    const { value, errors } = validateSatPrep(b);
    assert.deepEqual(errors, {});
    assert.deepEqual(value.plans[0].values.full.cells.constructor, []);
});

test('normalization fills the full shape and ignores junk', () => {
    assert.equal(normalizeSatPrep(null), null);
    assert.equal(normalizeSatPrep('junk'), null);
    const n = normalizeSatPrep({ options: { 0: { id: 'full', name: 'F' } }, rows: [null, { id: 'a', label: 'A' }], plans: [{ id: 'p' }] });
    assert.deepEqual(n.highlights, []);
    assert.deepEqual(n.addOns, []);
    assert.deepEqual(n.plans[0].values, { full: { price: '', cells: { a: [] } } });
    assert.equal(n.plans[0].badge, null);
    assert.equal(n.premium.isVisible, false);
});
