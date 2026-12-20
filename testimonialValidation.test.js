const test = require('node:test');
const assert = require('node:assert/strict');
const { validateTestimonial } = require('./testimonialValidation');
const { matchesCategory, testimonialMatchesCategory } = require('./testimonialCategories');

const valid = () => ({
    reviewerName: '  Maya R. ',
    reviewerRole: 'Student',
    gradeLevel: 'Class of 2027',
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

test('removed category slugs are rejected', () => {
    for (const slug of ['math', 'math/geometry', 'high-school-cs', 'skill-building/web-development']) {
        assert.ok(validateTestimonial({ ...valid(), categories: [slug] }).errors.categories, slug);
    }
});


test('middle school slugs: grade slugs valid, removed slugs rejected', () => {
    for (const slug of ['middle-school', 'middle-school/math-6', 'middle-school/math-7', 'middle-school/math-8', 'middle-school/algebra-1']) {
        assert.deepEqual(validateTestimonial({ ...valid(), categories: [slug] }).errors, {}, slug);
    }
    for (const slug of ['middle-school/math', 'middle-school/science', 'middle-school/math-science']) {
        assert.ok(validateTestimonial({ ...valid(), categories: [slug] }).errors.categories, slug);
    }
    assert.ok(testimonialMatchesCategory(['middle-school/math-8'], 'middle-school'));
    assert.ok(!testimonialMatchesCategory(['middle-school/math-8'], 'middle-school/algebra-1'));
});

test('high school slugs: current ones valid, removed ones rejected', () => {
    for (const slug of ['high-school/ap-calculus', 'high-school/ap-statistics', 'high-school/geometry']) {
        assert.deepEqual(validateTestimonial({ ...valid(), categories: [slug] }).errors, {}, slug);
    }
    for (const slug of ['high-school/ap-calculus-ab', 'high-school/ap-calculus-bc', 'high-school/algebra-1']) {
        assert.ok(validateTestimonial({ ...valid(), categories: [slug] }).errors.categories, slug);
    }
    assert.ok(testimonialMatchesCategory(['high-school/ap-statistics'], 'high-school'));
    assert.ok(!testimonialMatchesCategory(['high-school/ap-statistics'], 'high-school/ap-calculus'));
});

test('computer science group and its children are removed', () => {
    for (const slug of ['computer-science', 'computer-science/cloud-computing', 'computer-science/python']) {
        assert.ok(validateTestimonial({ ...valid(), categories: [slug] }).errors.categories, slug);
    }
    assert.deepEqual(validateTestimonial({ ...valid(), categories: ['high-school/ap-csp', 'high-school/ap-csa', 'high-school/cloud-computing'] }).errors, {});
});
