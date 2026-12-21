// Database reads about programs and the testimonials that use them.
const { normalizeProgramMap, buildValidTags, isPlainObject, toList } = require('../validation/programValidation');
const { PROGRAMS_PATH, TESTIMONIALS_PATH } = require('../lib/dbPaths');

const testimonialTags = (raw) => toList(raw).filter((x) => typeof x === 'string');

// Reads all programs (hidden ones included), normalized and sorted. Throws on database errors.
const readPrograms = async (db, withTimeout) => {
    const snap = await withTimeout(db.ref(PROGRAMS_PATH).once('value'));
    return normalizeProgramMap(snap.val());
};

// Set of valid testimonial tags from the database: `sat` plus every program and item.
const readValidTags = async (db, withTimeout) => buildValidTags(await readPrograms(db, withTimeout));

// Reads testimonials and returns an array of tag arrays (one per testimonial).
const readTestimonialTags = async (db, withTimeout) => {
    const snap = await withTimeout(db.ref(TESTIMONIALS_PATH).once('value'));
    const raw = snap.val();
    if (!isPlainObject(raw)) return [];
    return Object.keys(raw).map((k) => (isPlainObject(raw[k]) ? testimonialTags(raw[k].categories) : []));
};

module.exports = { readPrograms, readValidTags, readTestimonialTags };
