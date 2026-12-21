const test = require('node:test');
const assert = require('node:assert/strict');
const { validateTestimonial: validate, GRADE_LEVELS } = require('../src/validation/testimonialValidation');
const { matchesCategory, testimonialMatchesCategory } = require('../src/validation/testimonialCategories');

const TAGS = new Set(['sat', 'high-school', 'high-school/algebra-2', 'high-school/geometry', 'middle-school', 'middle-school/math-6']);
const validateTestimonial = (body, tags = TAGS) => validate(body, tags);

const valid = () => ({
    reviewerName: '  Maya R. ',
    reviewerRole: 'Student',
    gradeLevel: '11th Grade',
    reviewDate: '2026-10-05',
    categories: ['sat', 'high-school/algebra-2'],
    quote: ' Great tutor. '
});

test('valid input is normalized with defaults', () => {
    const { value, errors } = validateTestimonial(valid());
    assert.deepEqual(errors, {});
    assert.equal(value.reviewerName, 'Maya R.');
    assert.equal(value.quote, 'Great tutor.');
    assert.equal(value.isVerified, true);
    assert.equal(value.rating, null);
    assert.equal(value.pictureUrl, null);
});

test('isVerified false is respected, non-boolean rejected', () => {
    assert.equal(validateTestimonial({ ...valid(), isVerified: false }).value.isVerified, false);
    assert.ok(validateTestimonial({ ...valid(), isVerified: 'yes' }).errors.isVerified);
});

for (const field of ['reviewerName', 'reviewerRole', 'gradeLevel', 'reviewDate', 'categories', 'quote']) {
    test(`missing ${field}`, () => {
        const b = valid();
        delete b[field];
        assert.ok(validateTestimonial(b).errors[field]);
    });
}

test('blank and overlong strings rejected', () => {
    assert.ok(validateTestimonial({ ...valid(), reviewerName: '   ' }).errors.reviewerName);
    assert.ok(validateTestimonial({ ...valid(), reviewerName: 'x'.repeat(81) }).errors.reviewerName);
    assert.ok(validateTestimonial({ ...valid(), gradeLevel: 'x'.repeat(41) }).errors.gradeLevel);
    assert.ok(validateTestimonial({ ...valid(), quote: 'x'.repeat(2001) }).errors.quote);
    assert.deepEqual(validateTestimonial({ ...valid(), quote: 'x'.repeat(2000) }).errors, {});
});

test('bad role', () => {
    assert.ok(validateTestimonial({ ...valid(), reviewerRole: 'Teacher' }).errors.reviewerRole);
    assert.deepEqual(validateTestimonial({ ...valid(), reviewerRole: 'Parent/Guardian' }).errors, {});
});

test('categories: unknown, duplicate, empty, non-array', () => {
    assert.ok(validateTestimonial({ ...valid(), categories: ['nope'] }).errors.categories);
    assert.ok(validateTestimonial({ ...valid(), categories: ['sat', 'sat'] }).errors.categories);
    assert.ok(validateTestimonial({ ...valid(), categories: [] }).errors.categories);
    assert.ok(validateTestimonial({ ...valid(), categories: 'sat' }).errors.categories);
    assert.ok(validateTestimonial({ ...valid(), categories: [1] }).errors.categories);
    assert.deepEqual(validateTestimonial({ ...valid(), categories: ['high-school'] }).errors, {});
    assert.ok(validateTestimonial({ ...valid(), categories: ['high-school/ap-csp'] }).errors.categories);
});

test('impossible and malformed dates', () => {
    for (const d of ['2026-02-30', '2026-13-01', '2026-1-1', 'Oct 2026', '2026-10-05T00:00:00Z', 20261005]) {
        assert.ok(validateTestimonial({ ...valid(), reviewDate: d }).errors.reviewDate, String(d));
    }
    assert.deepEqual(validateTestimonial({ ...valid(), reviewDate: '2028-02-29' }).errors, {});
    assert.ok(validateTestimonial({ ...valid(), reviewDate: '2027-02-29' }).errors.reviewDate);
});

test('rating bounds', () => {
    for (const r of [0, 6, 4.5, '4', NaN]) {
        assert.ok(validateTestimonial({ ...valid(), rating: r }).errors.rating, String(r));
    }
    assert.equal(validateTestimonial({ ...valid(), rating: 4 }).value.rating, 4);
    assert.equal(validateTestimonial({ ...valid(), rating: null }).value.rating, null);
});

test('picture URLs', () => {
    const ok = ['https://example.com/a.jpg', 'data:image/png;base64,iVBORw0KGgo=', 'data:image/webp;base64,AAAA'];
    for (const u of ok) assert.deepEqual(validateTestimonial({ ...valid(), pictureUrl: u }).errors, {}, u);
    const bad = [
        'http://example.com/a.jpg', 'javascript:alert(1)', 'data:image/svg+xml;base64,AAAA',
        'data:text/html;base64,AAAA', 'ftp://example.com/a.png', 'not a url', 'https://', 42,
        'https://example.com/' + 'a'.repeat(80000)
    ];
    for (const u of bad) assert.ok(validateTestimonial({ ...valid(), pictureUrl: u }).errors.pictureUrl, String(u).slice(0, 40));
    assert.equal(validateTestimonial({ ...valid(), pictureUrl: '' }).value.pictureUrl, null);
});

test('unknown fields are dropped', () => {
    const { value } = validateTestimonial({ ...valid(), id: 'x', createdAt: 'y', admin: true });
    assert.equal('id' in value, false);
    assert.equal('createdAt' in value, false);
    assert.equal('admin' in value, false);
});

test('non-object bodies', () => {
    for (const b of [undefined, null, 'str', 5, [], true]) {
        const r = validateTestimonial(b);
        assert.ok(r.errors.body);
        assert.equal(r.value, null);
    }
});

test('parent/child category matching', () => {
    assert.ok(matchesCategory('high-school/geometry', 'high-school'));
    assert.ok(matchesCategory('high-school', 'high-school'));
    assert.ok(matchesCategory('high-school/geometry', 'high-school/geometry'));
    assert.ok(!matchesCategory('high-school/geometry', 'high-school/algebra-2'));
    assert.ok(!matchesCategory('high-school', 'high-school/geometry'));
    assert.ok(!matchesCategory('high-school-extra', 'high-school'));
    assert.ok(testimonialMatchesCategory(['sat', 'high-school/physics'], 'high-school'));
    assert.ok(!testimonialMatchesCategory(['sat'], 'high-school'));
    assert.ok(!testimonialMatchesCategory(undefined, 'high-school'));
});

test('high school and middle school groups do not match each other', () => {
    assert.ok(!matchesCategory('high-school/geometry', 'middle-school'));
    assert.ok(!matchesCategory('middle-school/algebra-1', 'high-school'));
    assert.ok(!matchesCategory('high-school/geometry', 'middle-school/algebra-1'));
    assert.ok(!matchesCategory('middle-school/algebra-1', 'high-school/geometry'));
    assert.ok(!testimonialMatchesCategory(['middle-school/algebra-1'], 'high-school'));
    assert.ok(!testimonialMatchesCategory(['high-school/geometry'], 'middle-school'));
    assert.ok(testimonialMatchesCategory(['middle-school/algebra-1'], 'middle-school'));
});

test('categories come from the set that is passed in', () => {
    const tags = new Set(['sat', 'new-program', 'new-program/thing']);
    assert.deepEqual(validate({ ...valid(), categories: ['new-program/thing'] }, tags).errors, {});
    assert.ok(validate({ ...valid(), categories: ['high-school'] }, tags).errors.categories);
    assert.throws(() => validate(valid()), TypeError);
    assert.throws(() => validate(valid(), ['sat']), TypeError);
});

test('grade level: list, legacy format, trimming', () => {
    assert.deepEqual(GRADE_LEVELS, ['6th Grade', '7th Grade', '8th Grade', '9th Grade', '10th Grade', '11th Grade', '12th Grade', 'Graduated']);
    for (const g of GRADE_LEVELS) assert.deepEqual(validateTestimonial({ ...valid(), gradeLevel: g }).errors, {}, g);
    assert.equal(validateTestimonial({ ...valid(), gradeLevel: '  8th Grade ' }).value.gradeLevel, '8th Grade');
    assert.equal(validateTestimonial({ ...valid(), gradeLevel: 'Class of 2027' }).value.gradeLevel, 'Class of 2027');
});

test('grade level: anything else is rejected', () => {
    for (const g of ['5th Grade', '13th Grade', 'graduated', 'Class of 27', 'Class of 20277', 'Class of 2027x', '8th grade', 'Freshman', 5, null, ['8th Grade']]) {
        assert.ok(validateTestimonial({ ...valid(), gradeLevel: g }).errors.gradeLevel, String(g));
    }
    assert.equal(validateTestimonial({ ...valid(), gradeLevel: 'Freshman' }).errors.gradeLevel, 'Choose a grade level from the list');
    assert.equal(validateTestimonial({ ...valid(), gradeLevel: '  ' }).errors.gradeLevel, 'Grade level is required');
});
