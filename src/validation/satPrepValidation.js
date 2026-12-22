// Pure helpers for the single SAT Prep record: validation and normalization.
const { ICONS, titleKey, toList, isPlainObject, fields } = require('./programValidation');

const { reqString, optString, optIcon } = fields;

const SAT_ICONS = ICONS;
const BADGE_COLORS = ['red', 'amber', 'green', 'blue', 'black'];
const SAT_ID_RE = /^[a-z][a-z0-9-]{0,39}$/;

const SAT_LIMITS = {
    title: 100, subtitle: 200,
    highlights: 6, highlightTitle: 60, highlightText: 200,
    options: 3, optionName: 40, optionDetail: 60,
    rows: 20, rowLabel: 60,
    plans: 6, planName: 60, badgeText: 30, ctaLabel: 30, price: 30, cellLines: 3, cellLine: 200,
    premiumTitle: 80, premiumDetail: 80, premiumPrice: 40,
    addOnsHeading: 80, addOns: 6, addOnTitle: 80, addOnPrices: 4, addOnPrice: 40, addOnDescription: 300,
    addOnPoints: 8, addOnPointLabel: 60, addOnPointText: 200
};

const COLOR_SET = new Set(BADGE_COLORS);
const ICON_SET = new Set(SAT_ICONS);

const isSatId = (v) => typeof v === 'string' && SAT_ID_RE.test(v);
// Ids may spell Object.prototype members ("constructor"), so only own keys are read.
const own = (obj, key) => (isPlainObject(obj) && Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined);

// ---- validation ----

// Validates a list of objects. `each(entry, path)` returns the clean entry.
const list = (raw, { label, path, min = 0, max }, errors, each) => {
    if ((raw === undefined || raw === null) && min === 0) return [];
    if (!Array.isArray(raw)) { errors[path] = min ? `Add at least one ${label}` : 'This must be a list'; return []; }
    if (raw.length < min) { errors[path] = `Add at least one ${label}`; return []; }
    if (raw.length > max) { errors[path] = `Use at most ${max} ${label}s`; return []; }
    const out = [];
    raw.forEach((entry, i) => {
        const p = `${path}.${i}`;
        if (!isPlainObject(entry)) errors[p] = `This ${label} is not valid`;
        else out.push(each(entry, p));
    });
    return out;
};

const satId = (entry, label, used, errors, path) => {
    const id = entry.id;
    if (!isSatId(id)) {
        errors[`${path}.id`] = `${label} id must start with a letter and use only lowercase letters, numbers and hyphens (max 40 characters)`;
        return null;
    }
    if (used.has(id)) errors[`${path}.id`] = `${label} ids must be unique`;
    used.add(id);
    return id;
};

const validateCell = (raw, errors, path) => {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw)) { errors[path] = 'This cell must be a list of lines'; return []; }
    if (raw.length > SAT_LIMITS.cellLines) { errors[path] = `Use at most ${SAT_LIMITS.cellLines} lines`; return []; }
    const out = [];
    raw.forEach((line) => {
        const holder = {};
        reqString({ line }, 'line', 'Each line', SAT_LIMITS.cellLine, errors, path, holder);
        if (holder.line !== undefined) out.push(holder.line);
    });
    return out;
};

// One entry per option id; cells for unknown rows and values for unknown options are dropped.
const validateValues = (raw, optionIds, rowIds, errors, path) => {
    const values = {};
    if (!isPlainObject(raw)) { errors[path] = 'Add the price and details for each option'; return values; }
    for (const optionId of optionIds) {
        const p = `${path}.${optionId}`;
        const entry = own(raw, optionId);
        if (!isPlainObject(entry)) { errors[p] = 'Add the price and details for this option'; continue; }
        const value = {};
        optString(entry, 'price', 'Price', SAT_LIMITS.price, errors, `${p}.price`, value);
        const cellsIn = entry.cells === undefined || entry.cells === null ? {} : entry.cells;
        const cells = {};
        if (!isPlainObject(cellsIn)) errors[`${p}.cells`] = 'The details are not valid';
        else for (const rowId of rowIds) cells[rowId] = validateCell(own(cellsIn, rowId), errors, `${p}.cells.${rowId}`);
        values[optionId] = { price: value.price, cells };
    }
    return values;
};

// Add-ons saved before `prices` existed have a single `price` string.
const addOnPriceList = (a) => (a.prices === undefined || a.prices === null
    ? (a.price === undefined || a.price === null ? [] : [a.price])
    : a.prices);

const validatePrices = (raw, errors, path) => {
    if (!Array.isArray(raw) || raw.length === 0) { errors[path] = 'Add at least one price'; return []; }
    if (raw.length > SAT_LIMITS.addOnPrices) { errors[path] = `Use at most ${SAT_LIMITS.addOnPrices} prices`; return []; }
    const out = [];
    raw.forEach((price, i) => {
        const holder = {};
        reqString({ price }, 'price', 'Price', SAT_LIMITS.addOnPrice, errors, `${path}.${i}`, holder);
        if (holder.price !== undefined) out.push(holder.price);
    });
    return out;
};

const validateBadge = (raw, errors, path) => {
    if (raw === undefined || raw === null) return null;
    if (!isPlainObject(raw)) { errors[path] = 'This badge is not valid'; return null; }
    const badge = {};
    reqString(raw, 'text', 'Badge text', SAT_LIMITS.badgeText, errors, `${path}.text`, badge);
    if (!COLOR_SET.has(raw.color)) errors[`${path}.color`] = 'Choose a valid badge color';
    return { text: badge.text, color: raw.color };
};

const flag = (raw, dflt, label, errors, path) => {
    if (raw === undefined || raw === null) return dflt;
    if (typeof raw !== 'boolean') { errors[path] = `${label} must be yes or no`; return dflt; }
    return raw;
};

// Pure. Validates the editable fields. Returns { value, errors }.
// Unknown fields are ignored; createdAt and updatedAt are never taken from `body`.
const validateSatPrep = (body) => {
    const errors = {};
    if (!isPlainObject(body)) return { value: null, errors: { body: 'The submitted form data is not valid' } };
    const head = {};
    reqString(body, 'title', 'Title', SAT_LIMITS.title, errors, 'title', head);
    optString(body, 'subtitle', 'Subtitle', SAT_LIMITS.subtitle, errors, 'subtitle', head);
    optString(body, 'addOnsHeading', 'Add-ons heading', SAT_LIMITS.addOnsHeading, errors, 'addOnsHeading', head);

    const highlights = list(body.highlights, { label: 'highlight', path: 'highlights', max: SAT_LIMITS.highlights }, errors, (h, p) => {
        const out = {};
        optIcon(h, errors, `${p}.icon`, out);
        reqString(h, 'title', 'Highlight title', SAT_LIMITS.highlightTitle, errors, `${p}.title`, out);
        optString(h, 'text', 'Highlight text', SAT_LIMITS.highlightText, errors, `${p}.text`, out);
        return { icon: out.icon, title: out.title, text: out.text };
    });

    const optionIds = new Set();
    const options = list(body.options, { label: 'price option', path: 'options', min: 1, max: SAT_LIMITS.options }, errors, (o, p) => {
        const id = satId(o, 'Option', optionIds, errors, p);
        const out = {};
        reqString(o, 'name', 'Option name', SAT_LIMITS.optionName, errors, `${p}.name`, out);
        optString(o, 'detail', 'Option detail', SAT_LIMITS.optionDetail, errors, `${p}.detail`, out);
        return { id, name: out.name, detail: out.detail };
    });

    const rowIds = new Set();
    const rows = list(body.rows, { label: 'row', path: 'rows', min: 1, max: SAT_LIMITS.rows }, errors, (r, p) => {
        const id = satId(r, 'Row', rowIds, errors, p);
        const out = {};
        reqString(r, 'label', 'Row label', SAT_LIMITS.rowLabel, errors, `${p}.label`, out);
        return { id, label: out.label };
    });

    const planIds = new Set();
    const planNames = new Set();
    let highlightedSeen = false;
    const plans = list(body.plans, { label: 'plan', path: 'plans', min: 1, max: SAT_LIMITS.plans }, errors, (plan, p) => {
        const id = satId(plan, 'Plan', planIds, errors, p);
        const out = {};
        reqString(plan, 'name', 'Plan name', SAT_LIMITS.planName, errors, `${p}.name`, out);
        if (out.name !== undefined) {
            const key = titleKey(out.name);
            if (planNames.has(key)) errors[`${p}.name`] = 'Plan names must be unique';
            planNames.add(key);
        }
        const badge = validateBadge(plan.badge, errors, `${p}.badge`);
        const highlighted = flag(plan.highlighted, false, 'Highlighted', errors, `${p}.highlighted`);
        if (highlighted) {
            if (highlightedSeen) errors[`${p}.highlighted`] = 'Only one plan can be highlighted';
            highlightedSeen = true;
        }
        reqString(plan, 'ctaLabel', 'Button text', SAT_LIMITS.ctaLabel, errors, `${p}.ctaLabel`, out);
        const values = validateValues(plan.values, optionIds, rowIds, errors, `${p}.values`);
        return { id, name: out.name, badge, highlighted, ctaLabel: out.ctaLabel, values };
    });

    let premium = null;
    if (!isPlainObject(body.premium)) errors.premium = 'Add the premium package details';
    else {
        const out = {};
        const isVisible = flag(body.premium.isVisible, true, 'Visible', errors, 'premium.isVisible');
        reqString(body.premium, 'title', 'Premium title', SAT_LIMITS.premiumTitle, errors, 'premium.title', out);
        optString(body.premium, 'detail', 'Premium detail', SAT_LIMITS.premiumDetail, errors, 'premium.detail', out);
        reqString(body.premium, 'priceText', 'Premium price text', SAT_LIMITS.premiumPrice, errors, 'premium.priceText', out);
        premium = { isVisible, title: out.title, detail: out.detail, priceText: out.priceText };
    }

    const addOns = list(body.addOns, { label: 'add-on', path: 'addOns', max: SAT_LIMITS.addOns }, errors, (a, p) => {
        const out = {};
        reqString(a, 'title', 'Add-on title', SAT_LIMITS.addOnTitle, errors, `${p}.title`, out);
        const prices = validatePrices(addOnPriceList(a), errors, `${p}.prices`);
        optString(a, 'description', 'Add-on description', SAT_LIMITS.addOnDescription, errors, `${p}.description`, out);
        const points = list(a.points, { label: 'point', path: `${p}.points`, max: SAT_LIMITS.addOnPoints }, errors, (point, pp) => {
            const clean = {};
            optString(point, 'label', 'Point label', SAT_LIMITS.addOnPointLabel, errors, `${pp}.label`, clean);
            reqString(point, 'text', 'Point text', SAT_LIMITS.addOnPointText, errors, `${pp}.text`, clean);
            return { label: clean.label, text: clean.text };
        });
        return { title: out.title, prices, description: out.description, points };
    });

    if (Object.keys(errors).length) return { value: null, errors };
    return {
        value: {
            title: head.title, subtitle: head.subtitle, highlights, options, rows, plans,
            premium, addOnsHeading: head.addOnsHeading, addOns
        },
        errors: {}
    };
};

// ---- normalization of the stored record ----

const str = (v) => (typeof v === 'string' ? v : '');
const objects = (v) => toList(v).filter(isPlainObject);
// Entries of a keyed list, without those that have a missing or repeated id.
const withIds = (v) => {
    const used = new Set();
    return objects(v).filter((x) => {
        if (!isSatId(x.id) || used.has(x.id)) return false;
        used.add(x.id);
        return true;
    });
};

// Returns the full record shape, or null when nothing usable is stored.
const normalizeSatPrep = (raw) => {
    if (!isPlainObject(raw)) return null;
    const options = withIds(raw.options).map((o) => ({ id: o.id, name: str(o.name), detail: str(o.detail) }));
    const rows = withIds(raw.rows).map((r) => ({ id: r.id, label: str(r.label) }));
    const plans = withIds(raw.plans).map((p) => {
        const values = {};
        for (const o of options) {
            const entry = own(p.values, o.id);
            const cells = {};
            for (const r of rows) cells[r.id] = toList(own(own(entry, 'cells'), r.id)).filter((x) => typeof x === 'string');
            values[o.id] = { price: str(own(entry, 'price')), cells };
        }
        const badge = isPlainObject(p.badge) && str(p.badge.text)
            ? { text: p.badge.text, color: COLOR_SET.has(p.badge.color) ? p.badge.color : 'red' }
            : null;
        return { id: p.id, name: str(p.name), badge, highlighted: p.highlighted === true, ctaLabel: str(p.ctaLabel), values };
    });
    const premium = isPlainObject(raw.premium) ? raw.premium : null;
    return {
        title: str(raw.title),
        subtitle: str(raw.subtitle),
        highlights: objects(raw.highlights).map((h) => ({ icon: ICON_SET.has(h.icon) ? h.icon : null, title: str(h.title), text: str(h.text) })),
        options,
        rows,
        plans,
        premium: {
            isVisible: premium !== null && premium.isVisible !== false,
            title: str(premium && premium.title),
            detail: str(premium && premium.detail),
            priceText: str(premium && premium.priceText)
        },
        addOnsHeading: str(raw.addOnsHeading),
        addOns: objects(raw.addOns).map((a) => ({
            title: str(a.title),
            prices: toList(addOnPriceList(a)).filter((x) => typeof x === 'string' && x !== ''),
            description: str(a.description),
            points: objects(a.points).map((point) => ({ label: str(point.label), text: str(point.text) }))
        })),
        createdAt: str(raw.createdAt),
        updatedAt: str(raw.updatedAt)
    };
};

module.exports = { SAT_ICONS, BADGE_COLORS, SAT_LIMITS, SAT_ID_RE, validateSatPrep, normalizeSatPrep };
