const express = require('express');
const { makeWithDb } = require('../lib/withDb');
const { nextStamp } = require('../lib/timestamps');
const { PROGRAMS_PATH } = require('../lib/dbPaths');
const { bodyErrorHandler } = require('../middleware/errorHandler');
const { readPrograms, readTestimonialTags } = require('../services/programStore');
const {
    validateProgram, normalizeProgram, normalizeProgramMap, compareProgramOrder,
    isValidSlug, asNode, programIdError, generateProgramId, titleKey, isPlainObject, SAT_PREP_KEY
} = require('../validation/programValidation');

// A maximum-size valid program is about 0.7 MB in the worst case (every character JSON-escaped), 1 MB covers it.
const PROGRAM_BODY_LIMIT = '1mb';

// Ids that can name a program in a URL. The SAT Prep record is never one.
const isProgramId = (id) => isValidSlug(id) && id !== SAT_PREP_KEY;

const countTags = (tagLists) => {
    const counts = new Map();
    for (const tags of tagLists) for (const t of new Set(tags)) counts.set(t, (counts.get(t) || 0) + 1);
    return counts;
};

const usageFor = (programId, counts) => {
    const usage = {};
    for (const [tag, n] of counts) {
        if (tag === programId || tag.startsWith(`${programId}/`)) usage[tag] = n;
    }
    return usage;
};

const testimonialsUsingProgram = (programId, tagLists) =>
    tagLists.filter((tags) => tags.some((t) => t === programId || t.startsWith(`${programId}/`))).length;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const createProgramRouter = ({ getDb, requireAdmin, withTimeout, DbTimeoutError, now = () => new Date() }) => {
    const router = express.Router();
    const parseJson = express.json({ limit: PROGRAM_BODY_LIMIT });
    const withDb = makeWithDb({ label: 'Programs', getDb, DbTimeoutError });

    const tx = (db, path, fn) => withTimeout(db.ref(path).transaction(fn));
    const notFound = (res) => res.status(404).json({ status: "error", message: "Program not found" });
    const corrupt = (res) => res.status(500).json({ status: "error", message: "The stored programs are in an unexpected format. Nothing was changed" });
    const conflict = (res, message) => res.status(409).json({ status: "error", message });
    const invalid = (res, errors) => res.status(400).json({ status: "error", message: "Validation failed", errors });

    const withUsage = (program, counts) => ({ ...program, usage: usageFor(program.id, counts) });

    router.get('/programs', withDb(async (req, res, db) => {
        const programs = (await readPrograms(db, withTimeout)).filter((p) => p.isVisible);
        res.status(200).json({ status: "success", data: programs });
    }, 'list'));

    router.get('/admin/programs', requireAdmin, withDb(async (req, res, db) => {
        const programs = await readPrograms(db, withTimeout);
        const counts = countTags(await readTestimonialTags(db, withTimeout));
        res.status(200).json({ status: "success", data: programs.map((p) => withUsage(p, counts)) });
    }, 'list'));

    router.post('/programs', requireAdmin, parseJson, withDb(async (req, res, db) => {
        const body = req.body;
        const { value, errors } = validateProgram(body);
        const explicitId = isPlainObject(body) && body.id !== undefined && body.id !== null && body.id !== '' ? body.id : null;
        if (explicitId !== null) {
            const idErr = programIdError(explicitId);
            if (idErr) errors.id = idErr;
        }
        if (Object.keys(errors).length) return invalid(res, errors);

        const key = titleKey(value.title);
        let outcome = null;
        const result = await tx(db, PROGRAMS_PATH, (current) => {
            outcome = null;
            const node = asNode(current);
            // Anything that is not an object, an array or empty is never replaced.
            if (node === undefined) { outcome = { corrupt: true }; return undefined; }
            const cur = node || {};
            if (explicitId !== null && Object.prototype.hasOwnProperty.call(cur, explicitId)) {
                outcome = { conflict: 'A program with this id already exists' };
                return undefined;
            }
            const existing = normalizeProgramMap(cur);
            if (existing.some((p) => titleKey(p.title) === key)) {
                outcome = { conflict: 'A program with this title already exists' };
                return undefined;
            }
            const id = explicitId !== null ? explicitId : generateProgramId(value.title, Object.keys(cur));
            const order = existing.reduce((m, p) => (p.order !== Number.MAX_SAFE_INTEGER && p.order > m ? p.order : m), -1) + 1;
            const stamp = now().toISOString();
            outcome = { id };
            return { ...cur, [id]: { ...value, order, createdAt: stamp, updatedAt: stamp } };
        });
        if (outcome && outcome.corrupt) return corrupt(res);
        if (!result.committed || !outcome || !outcome.id) return conflict(res, (outcome && outcome.conflict) || 'Could not create the program, please retry');
        const stored = (result.snapshot.val() || {})[outcome.id];
        res.status(201).json({ status: "success", data: withUsage(normalizeProgram(outcome.id, stored), new Map()) });
    }, 'create'));

    // Must be registered before /programs/:id.
    router.put('/programs/order', requireAdmin, parseJson, withDb(async (req, res, db) => {
        const ids = isPlainObject(req.body) ? req.body.ids : undefined;
        if (!Array.isArray(ids)) return invalid(res, { ids: 'Send the list of program ids in the new order' });
        const counts = countTags(await readTestimonialTags(db, withTimeout));

        let outcome = null;
        const result = await tx(db, PROGRAMS_PATH, (current) => {
            outcome = null;
            // A null first run may just be an empty local cache: return null so the server forces a retry.
            const cur = asNode(current);
            if (cur === undefined) { outcome = { corrupt: true }; return undefined; }
            if (cur === null) { outcome = { empty: true }; return null; }
            const listed = normalizeProgramMap(cur).map((p) => p.id);
            const sameSet = ids.length === listed.length && new Set(ids).size === ids.length && ids.every((i) => listed.includes(i));
            if (!sameSet) { outcome = { conflict: true }; return undefined; }
            const next = { ...cur };
            ids.forEach((id, i) => { next[id] = { ...cur[id], order: i }; });
            outcome = { ok: true };
            return next;
        });
        if (outcome && outcome.corrupt) return corrupt(res);
        if (outcome && outcome.empty) {
            if (ids.length === 0) return res.status(200).json({ status: "success", data: [] });
            return conflict(res, 'The program list changed. Reload and try again');
        }
        if (!result.committed || !outcome || !outcome.ok) return conflict(res, 'The order must list every program exactly once. Reload and try again');
        res.status(200).json({
            status: "success",
            data: normalizeProgramMap(result.snapshot.val()).map((p) => withUsage(p, counts))
        });
    }, 'reorder'));

    router.put('/programs/:id', requireAdmin, parseJson, withDb(async (req, res, db) => {
        const { id } = req.params;
        if (!isProgramId(id)) return notFound(res);
        const body = req.body;
        const { value, errors } = validateProgram(body);
        if (isPlainObject(body)) {
            if (body.id !== undefined && body.id !== null && body.id !== id) errors.id = 'The id cannot be changed';
            if (typeof body.updatedAt !== 'string') errors.updatedAt = 'Reload the program before saving';
        }
        if (Object.keys(errors).length) return invalid(res, errors);

        const counts = countTags(await readTestimonialTags(db, withTimeout));
        const key = titleKey(value.title);
        let outcome = null;
        const result = await tx(db, PROGRAMS_PATH, (current) => {
            outcome = null;
            const cur = asNode(current);
            if (cur === undefined) { outcome = { corrupt: true }; return undefined; }
            if (cur === null) { outcome = { notFound: true }; return null; }
            if (!Object.prototype.hasOwnProperty.call(cur, id) || !isPlainObject(cur[id])) {
                outcome = { notFound: true };
                return undefined;
            }
            const existing = normalizeProgram(id, cur[id]);
            if (body.updatedAt !== existing.updatedAt) {
                outcome = { conflict: 'This program was changed elsewhere. Reload it and apply your edits again' };
                return undefined;
            }
            const others = normalizeProgramMap(cur).filter((p) => p.id !== id);
            if (others.some((p) => titleKey(p.title) === key)) {
                outcome = { conflict: 'A program with this title already exists' };
                return undefined;
            }
            const keep = new Set(value.groups.flatMap((g) => g.items.map((i) => i.id)));
            for (const g of existing.groups) {
                for (const it of g.items) {
                    const n = counts.get(`${id}/${it.id}`) || 0;
                    if (!keep.has(it.id) && n > 0) {
                        outcome = { conflict: `Cannot remove "${it.title}": ${plural(n, 'testimonial')} still ${n === 1 ? 'uses' : 'use'} it. Edit those testimonials first` };
                        return undefined;
                    }
                }
            }
            const stamp = nextStamp(existing.updatedAt, now);
            outcome = { ok: true };
            return {
                ...cur,
                [id]: {
                    ...value,
                    order: Number.isInteger(cur[id].order) ? cur[id].order : existing.order,
                    createdAt: existing.createdAt || stamp,
                    updatedAt: stamp
                }
            };
        });
        if (outcome && outcome.corrupt) return corrupt(res);
        if (outcome && outcome.notFound) return notFound(res);
        if (!result.committed || !outcome || !outcome.ok) return conflict(res, (outcome && outcome.conflict) || 'Could not save the program, please retry');
        res.status(200).json({ status: "success", data: withUsage(normalizeProgram(id, (result.snapshot.val() || {})[id]), counts) });
    }, 'update'));

    router.delete('/programs/:id', requireAdmin, withDb(async (req, res, db) => {
        const { id } = req.params;
        if (!isProgramId(id)) return notFound(res);
        const tagLists = await readTestimonialTags(db, withTimeout);
        const used = testimonialsUsingProgram(id, tagLists);
        let outcome = null;
        await tx(db, PROGRAMS_PATH, (current) => {
            outcome = null;
            const cur = asNode(current);
            if (cur === undefined) { outcome = { corrupt: true }; return undefined; }
            if (cur === null) { outcome = { notFound: true }; return null; }
            if (!Object.prototype.hasOwnProperty.call(cur, id)) { outcome = { notFound: true }; return undefined; }
            if (used > 0) { outcome = { conflict: true }; return undefined; }
            const rest = { ...cur };
            delete rest[id];
            outcome = { ok: true };
            return Object.keys(rest).length ? rest : null;
        });
        if (outcome && outcome.corrupt) return corrupt(res);
        if (outcome && outcome.notFound) return notFound(res);
        if (outcome && outcome.conflict) {
            return conflict(res, `Cannot delete this program: ${plural(used, 'testimonial')} ${used === 1 ? 'uses' : 'use'} it or its items. Edit those testimonials first`);
        }
        if (!outcome || !outcome.ok) return conflict(res, 'Could not delete the program, please retry');
        res.status(200).json({ status: "success", message: "Program deleted" });
    }, 'delete'));

    router.use(bodyErrorHandler);

    return router;
};

module.exports = { createProgramRouter, PROGRAM_BODY_LIMIT };
