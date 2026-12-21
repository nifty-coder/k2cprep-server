const { isValidSlug } = require('./programValidation');

// A testimonial tag is `sat`, `{programId}` or `{programId}/{itemId}`. Which tags exist comes from the database.
// Shape check only: unknown but well-formed tags are allowed (they match nothing).
const isWellFormedTag = (tag) => {
    if (typeof tag !== 'string') return false;
    const parts = tag.split('/');
    return parts.length <= 2 && parts.every(isValidSlug);
};

// A tag matches the selected slug if equal, or if it is a child of the selected parent.
const matchesCategory = (tag, selected) =>
    tag === selected || tag.startsWith(selected + '/');

const testimonialMatchesCategory = (categories, selected) =>
    Array.isArray(categories) && categories.some((tag) => matchesCategory(tag, selected));

module.exports = { isWellFormedTag, matchesCategory, testimonialMatchesCategory };
