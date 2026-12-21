// Pure helpers for the contact-form emails (no I/O, so they can be unit-tested).

const MAX_SUBCATEGORY = 100;

const escapeHtml = (value) =>
    String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

// Returns a clean single-line string, or '' when the value is absent or unusable.
// Never throws: bad input is treated as "not provided".
const normalizeSubcategory = (value) => {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_SUBCATEGORY) return '';
    return trimmed.replace(/[\r\n\u2028\u2029]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
};

const programWithSubcategory = (program, subcategory) =>
    subcategory ? `${program} (${subcategory})` : `${program}`;

const buildNotification = ({ name, email, phone, program, message, subcategory }) => {
    const sub = normalizeSubcategory(subcategory);
    const subject = sub
        ? `New Contact Form Submission from ${name} - ${program}: ${sub}`
        : `New Contact Form Submission from ${name} - ${program}`;
    const textOption = sub ? `      Subject/Option: ${sub}\n` : '';
    const htmlOption = sub ? `      <p><strong>Subject/Option:</strong> ${escapeHtml(sub)}</p>\n` : '';
    const text = `
      Name: ${name}
      Email: ${email}
      Phone: ${phone}
      Program Interest: ${program}
${textOption}      
      Message:
      ${message}
    `;
    const html = `
      <h2>New Contact Form Submission</h2>
      <p><strong>Name:</strong> ${name}</p>
      <p><strong>Email:</strong> ${email}</p>
      <p><strong>Phone:</strong> ${phone}</p>
      <p><strong>Program Interest:</strong> ${program}</p>
${htmlOption}      <p><strong>Message:</strong></p>
      <p>${message}</p>
    `;
    return { subject, text, html };
};

const buildConfirmationText = ({ name, program, subcategory }) => {
    const topic = programWithSubcategory(program, normalizeSubcategory(subcategory));
    return `Hi ${name},
        
    Thank you for reaching out to K2C Prep! We have received your inquiry about ${topic}.
        
    We will review your message and get back to you as soon as possible.
        
    Best regards,
    K2C Prep Team
    `;
};

const REQUIRED_CONTACT_FIELDS = ['name', 'email', 'phone', 'program', 'message'];

// True when every required field is a non-blank string. Never throws, whatever the input is.
const hasRequiredContactFields = (body) => {
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return false;
    return REQUIRED_CONTACT_FIELDS.every((field) => typeof body[field] === 'string' && body[field].trim().length > 0);
};

module.exports = { hasRequiredContactFields, REQUIRED_CONTACT_FIELDS, normalizeSubcategory, escapeHtml, buildNotification, buildConfirmationText, MAX_SUBCATEGORY };
