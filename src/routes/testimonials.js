const express = require('express');
const { testimonialMatchesCategory, isWellFormedTag } = require('../validation/testimonialCategories');
const { validateTestimonial, ROLES } = require('../validation/testimonialValidation');
const { makeDbErrorResponse } = require('../lib/dbHelpers');
const { TESTIMONIALS_PATH } = require('../lib/dbPaths');

const toArray = (v) => {
    if (Array.isArray(v)) return v.filter((x) => typeof x === 'string');
    if (v && typeof v === 'object') return Object.values(v).filter((x) => typeof x === 'string');
    return [];
};

const normalizeTestimonial = (id, r) => {
    const rec = r && typeof r === 'object' ? r : {};
    return {
        id,
        pictureUrl: typeof rec.pictureUrl === 'string' ? rec.pictureUrl : null,
        reviewerName: typeof rec.reviewerName === 'string' ? rec.reviewerName : '',
        reviewerRole: rec.reviewerRole === 'Parent/Guardian' ? 'Parent/Guardian' : 'Student',
        gradeLevel: typeof rec.gradeLevel === 'string' ? rec.gradeLevel : '',
        isVerified: rec.isVerified === true,
        reviewDate: typeof rec.reviewDate === 'string' ? rec.reviewDate : '',
        categories: toArray(rec.categories),
        quote: typeof rec.quote === 'string' ? rec.quote : '',
        rating: Number.isInteger(rec.rating) ? rec.rating : null,
        createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : '',
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : ''
    };
};

// Ids that could be unsafe as RTDB paths are treated as "not found".
const isSafeId = (id) =>
    typeof id === 'string' && id.length > 0 && id.length <= 128 &&
    !/[.#$\[\]\/\u0000-\u001f\u007f]/.test(id);

// getDb() returns the database or null when not configured.
// loadValidTags() resolves to a Set of valid tags (`sat` plus programs from the database) or rejects.
const createTestimonialRouter = ({ getDb, requireAdmin, withTimeout, DbTimeoutError, loadValidTags }) => {
    const router = express.Router();
    const dbErrorResponse = makeDbErrorResponse('Testimonials', DbTimeoutError);
    const notConfigured = (res) =>
        res.status(503).json({ status: "error", message: "Testimonials service is not configured" });

    router.get('/testimonials', async (req, res) => {
        const { category, role, grade } = req.query;
        if (category !== undefined && !isWellFormedTag(category)) {
            return res.status(400).json({ status: "error", message: "Invalid category" });
        }
        if (role !== undefined && (typeof role !== 'string' || !ROLES.includes(role))) {
            return res.status(400).json({ status: "error", message: "Unknown role" });
        }
        if (grade !== undefined && (typeof grade !== 'string' || grade.length > 40)) {
            return res.status(400).json({ status: "error", message: "Invalid grade" });
        }
        const db = getDb();
        if (!db) return notConfigured(res);

        try {
            const snapshot = await withTimeout(db.ref(TESTIMONIALS_PATH).once('value'));
            const raw = snapshot.val() || {};
            let list = Object.keys(raw).map((id) => normalizeTestimonial(id, raw[id]));
            if (category) list = list.filter((t) => testimonialMatchesCategory(t.categories, category));
            if (role) list = list.filter((t) => t.reviewerRole === role);
            if (grade !== undefined) list = list.filter((t) => t.gradeLevel === grade);
            list.sort((a, b) =>
                b.reviewDate.localeCompare(a.reviewDate) || b.createdAt.localeCompare(a.createdAt));
            res.status(200).json({ status: "success", data: list });
        } catch (error) {
            dbErrorResponse(res, error, 'list');
        }
    });

    // Resolves the valid tags, or sends a 503 and returns null.
    const tagsOr503 = async (res) => {
        try {
            return await loadValidTags();
        } catch (error) {
            dbErrorResponse(res, error, 'list');
            return null;
        }
    };

    router.post('/testimonials', requireAdmin, async (req, res) => {
        const db = getDb();
        if (!db) return notConfigured(res);
        const validTags = await tagsOr503(res);
        if (!validTags) return;
        const { value, errors } = validateTestimonial(req.body, validTags);
        if (Object.keys(errors).length) {
            return res.status(400).json({ status: "error", message: "Validation failed", errors });
        }

        try {
            const now = new Date().toISOString();
            const ref = db.ref(TESTIMONIALS_PATH).push();
            const record = { ...value, createdAt: now, updatedAt: now };
            await withTimeout(ref.set(record));
            res.status(201).json({ status: "success", data: normalizeTestimonial(ref.key, record) });
        } catch (error) {
            dbErrorResponse(res, error, 'create');
        }
    });

    router.put('/testimonials/:id', requireAdmin, async (req, res) => {
        const { id } = req.params;
        if (!isSafeId(id)) {
            return res.status(404).json({ status: "error", message: "Testimonial not found" });
        }
        const db = getDb();
        if (!db) return notConfigured(res);
        const validTags = await tagsOr503(res);
        if (!validTags) return;
        const { value, errors } = validateTestimonial(req.body, validTags);
        if (Object.keys(errors).length) {
            return res.status(400).json({ status: "error", message: "Validation failed", errors });
        }

        try {
            const ref = db.ref(`${TESTIMONIALS_PATH}/${id}`);
            const now = new Date().toISOString();
            const result = await withTimeout(ref.transaction((current) => {
                // The first run may see a null local cache; returning null is a no-op that
                // forces a retry with the real server value if the record exists.
                if (current === null || typeof current !== 'object') return null;
                const createdAt = typeof current.createdAt === 'string' ? current.createdAt : now;
                return { ...value, createdAt, updatedAt: now };
            }));
            if (!result.committed || !result.snapshot.exists()) {
                return res.status(404).json({ status: "error", message: "Testimonial not found" });
            }
            res.status(200).json({ status: "success", data: normalizeTestimonial(id, result.snapshot.val()) });
        } catch (error) {
            dbErrorResponse(res, error, 'update');
        }
    });

    router.delete('/testimonials/:id', requireAdmin, async (req, res) => {
        const { id } = req.params;
        if (!isSafeId(id)) {
            return res.status(404).json({ status: "error", message: "Testimonial not found" });
        }
        const db = getDb();
        if (!db) return notConfigured(res);

        try {
            const ref = db.ref(`${TESTIMONIALS_PATH}/${id}`);
            let existed = false;
            await withTimeout(ref.transaction((current) => {
                existed = current !== null;
                return null;
            }));
            if (!existed) {
                return res.status(404).json({ status: "error", message: "Testimonial not found" });
            }
            res.status(200).json({ status: "success", message: "Testimonial deleted" });
        } catch (error) {
            dbErrorResponse(res, error, 'delete');
        }
    });

    return router;
};

module.exports = { createTestimonialRouter, normalizeTestimonial };
