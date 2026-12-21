// Pure helpers for metrics: event validation, normalization and storage keys. No names, IPs or user agents are kept.
const crypto = require('crypto');

const EVENT_TYPES = ['pageview', 'plan_contact_click', 'js_error'];
// contact_sent and contact_failed are counted by the server only.
const METRIC_TYPES = ['pageview', 'plan_contact_click', 'contact_sent', 'contact_failed', 'js_error'];
const DEVICES = ['mobile', 'tablet', 'desktop'];
const KNOWN_PATHS = new Set(['/', '/why-k2c', '/programs', '/testimonials', '/contact']);
const INTERNAL_HOSTS = new Set(['k2cprep.com', 'ktocprep.com', 'k2cprep-website.web.app', 'localhost']);
const BOT_RE = /bot|crawl|spider|slurp|headless|lighthouse|preview/i;
const LIMITS = { path: 120, label: 80, message: 200, key: 120, host: 100 };

const isBot = (userAgent) => BOT_RE.test(String(userAgent || ''));

// Single line, no control characters, email addresses removed, at most `max` characters.
const cleanText = (value, max) => String(value)
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
    .replace(/[^\s@<>()"']+@[^\s@<>()"']+\.[a-z]{2,}/gi, '[email]')
    .trim()
    .slice(0, max)
    // A cut through a surrogate pair leaves half a character.
    .replace(/[\ud800-\udbff]$/, '')
    .trim();

// A string that is safe as one RTDB key.
const safeKey = (value) => {
    const key = String(value).replace(/[.#$\[\]\/\u0000-\u001f\u007f]/g, '_').slice(0, LIMITS.key);
    return key in Object.prototype ? `_${key}` : key;
};

// Pathname only; unknown pages are '/other'. Returns null for admin pages (not counted).
const normalizePath = (raw) => {
    const pathname = raw.split(/[?#]/)[0];
    if (/^\/admin/i.test(pathname)) return null;
    const trimmed = pathname.replace(/\/+$/, '') || '/';
    return KNOWN_PATHS.has(trimmed) ? trimmed : '/other';
};

// Hostname only, lowercased, without `www.`. Anything that is not a web address counts as direct.
const referrerHost = (referrer) => {
    if (!referrer) return '(direct)';
    let url;
    try {
        url = new URL(referrer);
    } catch (e) {
        return '(direct)';
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '(direct)';
    const host = url.hostname.toLowerCase().replace(/\.+$/, '').replace(/^www\./, '').slice(0, LIMITS.host);
    if (!host) return '(direct)';
    return INTERNAL_HOSTS.has(host) ? '(internal)' : host;
};

const pathKey = (p) => p.replace(/\//g, '|');
const keyPath = (k) => k.replace(/\|/g, '/');
const hostKey = (h) => safeKey(h.replace(/\./g, ','));
const keyHost = (k) => k.replace(/,/g, '.');
const errorKey = (message, p) => crypto.createHash('sha256').update(`${message}\n${p}`).digest('hex').slice(0, 16);

// Returns null for a malformed body, { ignore: true } for pages that are not counted, otherwise { event }.
const parseEvent = (body) => {
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
    const { type, path, referrer, device, detail } = body;
    const optional = (v) => v === undefined || v === null || typeof v === 'string';
    if (!EVENT_TYPES.includes(type) || typeof path !== 'string' || !path.startsWith('/')) return null;
    if (path.split(/[?#]/)[0].length > LIMITS.path || !optional(referrer) || !optional(detail)) return null;
    if (device !== undefined && device !== null && !DEVICES.includes(device)) return null;

    const page = normalizePath(path);
    if (page === null) return { ignore: true };
    const event = { type, path: page };
    if (type === 'pageview') {
        event.referrer = referrerHost(referrer);
        event.device = device || null;
    } else if (type === 'plan_contact_click') {
        event.label = cleanText(detail || '', LIMITS.label);
    } else {
        event.message = cleanText(detail || '', LIMITS.message) || 'Unknown error';
    }
    return { event };
};

module.exports = {
    EVENT_TYPES, METRIC_TYPES, DEVICES, LIMITS,
    isBot, cleanText, safeKey, normalizePath, referrerHost, pathKey, keyPath, hostKey, keyHost, errorKey, parseEvent
};
