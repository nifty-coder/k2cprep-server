const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSubcategory, escapeHtml, buildNotification, buildConfirmationText, hasRequiredContactFields } = require('../src/services/contactEmail');

const base = { name: 'Ana', email: 'ana@example.com', phone: '5551234567', program: 'SAT Prep', message: 'Hello there' };

// The exact templates the server used before subcategory support existed.
const oldSubject = ({ name, program }) => `New Contact Form Submission from ${name} - ${program}`;
const oldText = ({ name, email, phone, program, message }) => `
      Name: ${name}
      Email: ${email}
      Phone: ${phone}
      Program Interest: ${program}
      
      Message:
      ${message}
    `;
const oldHtml = ({ name, email, phone, program, message }) => `
      <h2>New Contact Form Submission</h2>
      <p><strong>Name:</strong> ${name}</p>
      <p><strong>Email:</strong> ${email}</p>
      <p><strong>Phone:</strong> ${phone}</p>
      <p><strong>Program Interest:</strong> ${program}</p>
      <p><strong>Message:</strong></p>
      <p>${message}</p>
    `;
const oldConfirmation = ({ name, program }) => `Hi ${name},
        
    Thank you for reaching out to K2C Prep! We have received your inquiry about ${program}.
        
    We will review your message and get back to you as soon as possible.
        
    Best regards,
    K2C Prep Team
    `;

test('absent subcategory leaves the emails exactly as before', () => {
    for (const sub of [undefined, null, '', '   ', 5, {}, ['x'], true, 'x'.repeat(101)]) {
        const n = buildNotification({ ...base, subcategory: sub });
        assert.equal(n.subject, oldSubject(base));
        assert.equal(n.text, oldText(base));
        assert.equal(n.html, oldHtml(base));
        assert.equal(buildConfirmationText({ ...base, subcategory: sub }), oldConfirmation(base));
    }
    const n = buildNotification(base);
    assert.equal(n.text, oldText(base));
});

test('subcategory appears in subject, text, html and confirmation', () => {
    const n = buildNotification({ ...base, subcategory: 'Grade 10 Roadmap' });
    assert.equal(n.subject, 'New Contact Form Submission from Ana - SAT Prep: Grade 10 Roadmap');
    assert.match(n.text, /Program Interest: SAT Prep\n      Subject\/Option: Grade 10 Roadmap\n/);
    assert.match(n.html, /<p><strong>Subject\/Option:<\/strong> Grade 10 Roadmap<\/p>/);
    const c = buildConfirmationText({ ...base, subcategory: 'Grade 10 Roadmap' });
    assert.match(c, /inquiry about SAT Prep \(Grade 10 Roadmap\)\./);
});

test('subcategory is trimmed, single-line and escaped in HTML', () => {
    assert.equal(normalizeSubcategory('  Algebra 1 (8th Grade) \n'), 'Algebra 1 (8th Grade)');
    assert.equal(normalizeSubcategory('a\r\nb\nc'), 'a b c');
    assert.equal(normalizeSubcategory('x'.repeat(100)), 'x'.repeat(100));
    assert.equal(normalizeSubcategory('x'.repeat(101)), '');
    const n = buildNotification({ ...base, subcategory: '<img src=x onerror=1>\nBcc: evil@x.com' });
    assert.ok(!n.subject.includes('\n'));
    assert.ok(n.html.includes('&lt;img src=x onerror=1&gt; Bcc: evil@x.com'));
    assert.ok(!n.html.includes('<img'));
    assert.equal(escapeHtml(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
});

test('required contact fields: all five must be non-blank strings', () => {
    assert.equal(hasRequiredContactFields(base), true);
    assert.equal(hasRequiredContactFields({ ...base, subcategory: undefined }), true);
    for (const field of ['name', 'email', 'phone', 'program', 'message']) {
        for (const bad of [undefined, null, '', '   ', '\n\t', 5, true, {}, [], ['x']]) {
            assert.equal(hasRequiredContactFields({ ...base, [field]: bad }), false, `${field}=${JSON.stringify(bad)}`);
        }
        const { [field]: _omit, ...rest } = base;
        assert.equal(hasRequiredContactFields(rest), false, `missing ${field}`);
    }
});

test('required contact fields: bad bodies never throw', () => {
    for (const body of [undefined, null, '', 'text', 7, [], [base], () => {}]) {
        assert.equal(hasRequiredContactFields(body), false);
    }
});
