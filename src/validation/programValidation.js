// Pure helpers for programs: allowed keys, validation, normalization, slug and tag helpers.

const TABS = ['school-subjects', 'college-admissions'];
const LAYOUTS = ['columns', 'stack', 'list'];
const THEMES = ['green', 'amber', 'purple', 'blue', 'red'];
const ICONS = [
    'book-open', 'graduation-cap', 'file-text', 'calculator', 'flask', 'code',
    'lightbulb', 'award', 'brain', 'target', 'users', 'star'
];
const IMAGE_KEYS = ['math', 'middle-school', 'college', 'technology'];
const IMAGE_POSITIONS = ['left', 'right'];

const ALLOWED = { tabs: TABS, layouts: LAYOUTS, themes: THEMES, icons: ICONS, imageKeys: IMAGE_KEYS, imagePositions: IMAGE_POSITIONS };

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_ID = 60;
// The SAT Prep record lives at /programs/sat-prep. It is not a program: readers skip it, writers keep it.
const SAT_PREP_KEY = 'sat-prep';
const RESERVED_IDS = new Set([
    'sat', 'order', SAT_PREP_KEY, 'school-subjects', 'math-tutoring', 'computer-science', 'college-admissions'
]);
const RESERVED_TITLES = new Set(['sat prep', 'sat', 'other / unsure']);

const LIMITS = {
    title: 80, subtitle: 160, description: 1000, panelTitle: 120, panelText: 500, ctaLabel: 60,
    image: 2000, groups: 8, items: 30,
    groupName: 60, itemTitle: 100, itemDescription: 300, shortLabel: 40
};

const TAB_SET = new Set(TABS);
const LAYOUT_SET = new Set(LAYOUTS);
const THEME_SET = new Set(THEMES);
const ICON_SET = new Set(ICONS);
const IMAGE_KEY_SET = new Set(IMAGE_KEYS);
const POSITION_SET = new Set(IMAGE_POSITIONS);

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const BAD_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

// ---- slugs and ids ----

// `prefix` makes the result start with a letter: "2026 Bootcamp" with prefix "program" is "program-2026-bootcamp".
const slugify = (text, fallback = 'item', prefix = null) => {
    let base = String(text == null ? '' : text)
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .replace(/-+$/g, '');
    if (!base) base = fallback;
    if (prefix && /^[0-9]/.test(base)) base = `${prefix}-${base}`;
    return base.slice(0, MAX_ID).replace(/-+$/g, '');
};

// Returns base, or base-2, base-3, ... not in `taken` (a Set). Result stays within MAX_ID.
const uniqueSlug = (base, taken) => {
    if (!taken.has(base)) return base;
    for (let n = 2; ; n += 1) {
        const suffix = `-${n}`;
        const candidate = base.slice(0, MAX_ID - suffix.length).replace(/-+$/g, '') + suffix;
        if (!taken.has(candidate)) return candidate;
    }
};

const isValidSlug = (s) => typeof s === 'string' && s.length > 0 && s.length <= MAX_ID && SLUG_RE.test(s);

// Program id: valid slug that is not reserved. Returns an error message or null.
const programIdError = (id) => {
    if (!isValidSlug(id) || !/^[a-z]/.test(id)) return 'Id must start with a letter and may only contain lowercase letters, numbers and single hyphens (max 60 characters)';
    if (RESERVED_IDS.has(id)) return 'That id is reserved';
    return null;
};

// Picks an id for a new program from its title, avoiding reserved ids and `existingIds` (iterable).
const generateProgramId = (title, existingIds) =>
    uniqueSlug(slugify(title, 'program', 'program'), new Set([...RESERVED_IDS, ...existingIds]));

const titleKey = (s) => String(s == null ? '' : s).trim().replace(/\s+/g, ' ').toLowerCase();

// ---- field helpers ----

const imageUrlError = (s) => {
    const msg = 'Image must be a library image or an https:// link';
    if (s.length > LIMITS.image) return `Image link must be at most ${LIMITS.image} characters`;
    if (/\s/.test(s)) return msg;
    try {
        const u = new URL(s);
        if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return msg;
    } catch (e) {
        return msg;
    }
    return null;
};

const reqString = (src, field, label, max, errors, path, out) => {
    const raw = src[field];
    if (typeof raw !== 'string' || raw.trim().length === 0) errors[path] = `${label} is required`;
    else if (raw.trim().length > max) errors[path] = `${label} must be at most ${max} characters`;
    else if (BAD_CHARS.test(raw)) errors[path] = `${label} contains unsupported characters`;
    else out[field] = raw.trim();
};

const optString = (src, field, label, max, errors, path, out) => {
    const raw = src[field];
    if (raw === undefined || raw === null) { out[field] = ''; return; }
    if (typeof raw !== 'string') errors[path] = `${label} must be text`;
    else if (raw.trim().length > max) errors[path] = `${label} must be at most ${max} characters`;
    else if (BAD_CHARS.test(raw)) errors[path] = `${label} contains unsupported characters`;
    else out[field] = raw.trim();
};

const enumField = (src, field, label, set, errors, out, fallback) => {
    const raw = src[field];
    if ((raw === undefined || raw === null) && fallback !== undefined) out[field] = fallback;
    else if (typeof raw === 'string' && set.has(raw)) out[field] = raw;
    else errors[field] = `Choose a valid ${label}`;
};

const optIcon = (src, errors, path, out) => {
    const raw = src.icon;
    if (raw === undefined || raw === null || raw === '') out.icon = null;
    else if (typeof raw === 'string' && ICON_SET.has(raw)) out.icon = raw;
    else errors[path] = 'Choose a valid icon';
};

const optBool = (src, field, label, dflt, errors, out) => {
    const raw = src[field];
    if (raw === undefined || raw === null) out[field] = dflt;
    else if (typeof raw !== 'boolean') errors[field] = `${label} must be yes or no`;
    else out[field] = raw;
};

// Client-supplied id for a group or item: undefined when absent, null (plus an error) when bad.
const suppliedId = (raw, label, errors, path) => {
    if (raw === undefined || raw === null || raw === '') return undefined;
    if (!isValidSlug(raw)) { errors[path] = `${label} id is not valid`; return null; }
    return raw;
};

// ---- validation ----

// Pure. Validates the editable fields of a program. Returns { value, errors }.
// Unknown fields are ignored; id, order, createdAt and updatedAt are never taken from `body`.
// Group and item ids are kept when sent, otherwise generated (title-based, -2, -3 on collision).
const validateProgram = (body) => {
    const errors = {};
    if (!isPlainObject(body)) return { value: null, errors: { body: 'The submitted form data is not valid' } };
    const value = {};

    reqString(body, 'title', 'Title', LIMITS.title, errors, 'title', value);
    if (value.title !== undefined && RESERVED_TITLES.has(titleKey(value.title))) {
        errors.title = 'That title is reserved';
    }
    optString(body, 'subtitle', 'Subtitle', LIMITS.subtitle, errors, 'subtitle', value);
    reqString(body, 'description', 'Description', LIMITS.description, errors, 'description', value);
    enumField(body, 'tab', 'tab', TAB_SET, errors, value);
    optBool(body, 'isVisible', 'Visible', true, errors, value);
    optBool(body, 'showOnHome', 'Show on Home', false, errors, value);
    enumField(body, 'layout', 'layout', LAYOUT_SET, errors, value);
    enumField(body, 'theme', 'theme', THEME_SET, errors, value);
    enumField(body, 'icon', 'icon', ICON_SET, errors, value);
    enumField(body, 'imagePosition', 'image position', POSITION_SET, errors, value, 'right');

    const img = body.image;
    if (img === undefined || img === null || (typeof img === 'string' && img.trim() === '')) value.image = null;
    else if (typeof img !== 'string') errors.image = 'Image must be a library image or an https:// link';
    else if (IMAGE_KEY_SET.has(img.trim())) value.image = img.trim();
    else {
        const err = imageUrlError(img.trim());
        if (err) errors.image = err; else value.image = img.trim();
    }

    optString(body, 'panelTitle', 'Panel title', LIMITS.panelTitle, errors, 'panelTitle', value);
    optString(body, 'panelText', 'Panel text', LIMITS.panelText, errors, 'panelText', value);
    reqString(body, 'ctaLabel', 'Button text', LIMITS.ctaLabel, errors, 'ctaLabel', value);

    const groupsIn = body.groups;
    const groups = [];
    if (!Array.isArray(groupsIn) || groupsIn.length === 0) {
        errors.groups = 'Add at least one group';
    } else if (groupsIn.length > LIMITS.groups) {
        errors.groups = `Use at most ${LIMITS.groups} groups`;
    } else {
        const usedGroupIds = new Set();
        const usedItemIds = new Set();
        const pending = [];

        groupsIn.forEach((g, gi) => {
            const gp = `groups.${gi}`;
            if (!isPlainObject(g)) { errors[gp] = 'This group is not valid'; return; }
            const group = {};
            const sid = suppliedId(g.id, 'Group', errors, `${gp}.id`);
            if (sid) {
                if (usedGroupIds.has(sid)) errors[`${gp}.id`] = 'Group ids must be unique';
                usedGroupIds.add(sid);
            }
            optString(g, 'name', 'Group name', LIMITS.groupName, errors, `${gp}.name`, group);
            optIcon(g, errors, `${gp}.icon`, group);
            const items = [];
            const itemsIn = g.items;
            if (itemsIn === undefined || itemsIn === null) {
                // no items is allowed
            } else if (!Array.isArray(itemsIn)) {
                errors[`${gp}.items`] = 'Items must be a list';
            } else if (itemsIn.length > LIMITS.items) {
                errors[`${gp}.items`] = `Use at most ${LIMITS.items} items per group`;
            } else {
                itemsIn.forEach((it, ii) => {
                    const ip = `${gp}.items.${ii}`;
                    if (!isPlainObject(it)) { errors[ip] = 'This item is not valid'; return; }
                    const item = {};
                    const isid = suppliedId(it.id, 'Item', errors, `${ip}.id`);
                    if (isid) {
                        if (usedItemIds.has(isid)) errors[`${ip}.id`] = 'Item ids must be unique within the program';
                        usedItemIds.add(isid);
                    }
                    reqString(it, 'title', 'Item title', LIMITS.itemTitle, errors, `${ip}.title`, item);
                    optString(it, 'description', 'Item description', LIMITS.itemDescription, errors, `${ip}.description`, item);
                    optIcon(it, errors, `${ip}.icon`, item);
                    optString(it, 'shortLabel', 'Short label', LIMITS.shortLabel, errors, `${ip}.shortLabel`, item);
                    const out = { id: isid || null, title: item.title, description: item.description, icon: item.icon, shortLabel: item.shortLabel };
                    items.push(out);
                    if (isid === undefined) pending.push({ kind: 'item', target: out });
                });
            }
            const gout = { id: sid || null, name: group.name, icon: group.icon, items };
            groups.push(gout);
            if (sid === undefined) pending.push({ kind: 'group', target: gout });
        });

        // Generate missing ids last so ids the client sent always win.
        for (const p of pending) {
            const isGroup = p.kind === 'group';
            const used = isGroup ? usedGroupIds : usedItemIds;
            const base = isGroup ? slugify(p.target.name, 'group', 'group') : slugify(p.target.title, 'item', 'item');
            p.target.id = uniqueSlug(base, used);
            used.add(p.target.id);
        }
    }

    if (Object.keys(errors).length) return { value: null, errors };
    return {
        value: {
            title: value.title, subtitle: value.subtitle, description: value.description, tab: value.tab,
            isVisible: value.isVisible, showOnHome: value.showOnHome, layout: value.layout, theme: value.theme,
            icon: value.icon, image: value.image, imagePosition: value.imagePosition,
            panelTitle: value.panelTitle, panelText: value.panelText, ctaLabel: value.ctaLabel,
            groups
        },
        errors: {}
    };
};

// ---- normalization of stored records ----

// RTDB drops nulls and empty arrays and turns sparse arrays into objects.
const toList = (v) => {
    if (Array.isArray(v)) return v;
    if (isPlainObject(v)) {
        return Object.keys(v)
            .sort((a, b) => (Number(a) - Number(b)) || (a < b ? -1 : a > b ? 1 : 0))
            .map((k) => v[k]);
    }
    return [];
};

const str = (v) => (typeof v === 'string' ? v : '');
const pick = (v, set, dflt) => (typeof v === 'string' && set.has(v) ? v : dflt);
const iconOrNull = (v) => (typeof v === 'string' && ICON_SET.has(v) ? v : null);

const normalizeImage = (v) => {
    if (typeof v !== 'string') return null;
    if (IMAGE_KEY_SET.has(v)) return v;
    return imageUrlError(v) ? null : v;
};

// Always returns the full program shape, whatever is stored. `id` is the database key.
const normalizeProgram = (id, raw) => {
    const r = isPlainObject(raw) ? raw : {};
    const usedGroups = new Set();
    const usedItems = new Set();
    const groups = toList(r.groups).map((g) => (isPlainObject(g) ? g : {})).map((g, gi) => {
        const name = str(g.name);
        const gid = isValidSlug(g.id) && !usedGroups.has(g.id) ? g.id : uniqueSlug(slugify(name, `group-${gi + 1}`, 'group'), usedGroups);
        usedGroups.add(gid);
        const items = toList(g.items).map((it) => (isPlainObject(it) ? it : {})).map((it, ii) => {
            const title = str(it.title);
            const iid = isValidSlug(it.id) && !usedItems.has(it.id) ? it.id : uniqueSlug(slugify(title, `item-${ii + 1}`, 'item'), usedItems);
            usedItems.add(iid);
            return { id: iid, title, description: str(it.description), icon: iconOrNull(it.icon), shortLabel: str(it.shortLabel) };
        });
        return { id: gid, name, icon: iconOrNull(g.icon), items };
    });
    return {
        id,
        title: str(r.title),
        subtitle: str(r.subtitle),
        description: str(r.description),
        tab: pick(r.tab, TAB_SET, 'school-subjects'),
        order: Number.isInteger(r.order) ? r.order : Number.MAX_SAFE_INTEGER,
        isVisible: r.isVisible !== false,
        showOnHome: r.showOnHome === true,
        layout: pick(r.layout, LAYOUT_SET, 'stack'),
        theme: pick(r.theme, THEME_SET, 'blue'),
        icon: pick(r.icon, ICON_SET, 'book-open'),
        image: normalizeImage(r.image),
        imagePosition: pick(r.imagePosition, POSITION_SET, 'right'),
        panelTitle: str(r.panelTitle),
        panelText: str(r.panelText),
        ctaLabel: str(r.ctaLabel),
        groups,
        createdAt: str(r.createdAt),
        updatedAt: str(r.updatedAt)
    };
};

// RTDB returns an array when most keys of a node are small integers (e.g. a program with id "1").
// Returns an object (arrays converted by index, holes skipped), null for no data, or undefined
// when the value is something else entirely (callers must then refuse to write).
const asNode = (v) => {
    if (v === null || v === undefined) return null;
    if (Array.isArray(v)) {
        const out = {};
        v.forEach((x, i) => { if (x !== null && x !== undefined) out[String(i)] = x; });
        return out;
    }
    return isPlainObject(v) ? v : undefined;
};

const compareProgramOrder = (a, b) => (a.order - b.order) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Normalizes the whole /programs node into a sorted list. Junk entries and the SAT Prep record are skipped.
const normalizeProgramMap = (input) => {
    const raw = asNode(input);
    if (!raw) return [];
    return Object.keys(raw)
        .filter((id) => id !== SAT_PREP_KEY && isValidSlug(id) && isPlainObject(raw[id]))
        .map((id) => normalizeProgram(id, raw[id]))
        .sort(compareProgramOrder);
};

// ---- tags ----

const programItemIds = (program) => {
    const ids = [];
    for (const g of program.groups) for (const i of g.items) ids.push(i.id);
    return ids;
};

// Valid testimonial tags for one program: `{id}` and `{id}/{itemId}`.
const listProgramTags = (program) => [program.id, ...programItemIds(program).map((i) => `${program.id}/${i}`)];

// Set of every valid tag: `sat` plus all programs (hidden ones included).
const buildValidTags = (programs) => {
    const tags = new Set(['sat']);
    for (const p of programs) for (const t of listProgramTags(p)) tags.add(t);
    return tags;
};

module.exports = {
    ALLOWED, TABS, LAYOUTS, THEMES, ICONS, IMAGE_KEYS, IMAGE_POSITIONS,
    LIMITS, MAX_ID, RESERVED_IDS, SAT_PREP_KEY, SLUG_RE,
    slugify, uniqueSlug, isValidSlug, programIdError, generateProgramId, titleKey,
    validateProgram, normalizeProgram, normalizeProgramMap, compareProgramOrder, asNode,
    listProgramTags, programItemIds, buildValidTags, toList, isPlainObject,
    // Field validators shared with satPrepValidation.js.
    fields: { reqString, optString, optIcon }
};
