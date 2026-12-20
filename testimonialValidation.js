const ROLES = ['Student', 'Parent/Guardian'];
const GRADE_LEVELS = [
    '6th Grade', '7th Grade', '8th Grade', '9th Grade', '10th Grade', '11th Grade', '12th Grade', 'Graduated'
];
const GRADE_LEVEL_SET = new Set(GRADE_LEVELS);
// Older testimonials use "Class of YYYY"; they stay valid so they can still be edited.
const LEGACY_GRADE = /^Class of \d{4}$/;
const MAX_PICTURE = 80000;
const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const isRealDate = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return false;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
};

const validPicture = (s) => {
    if (s.length > MAX_PICTURE) return 'Photo is too large; use a smaller image or a link instead';
    if (s.startsWith('data:')) {
        return DATA_URL.test(s) ? null : 'Photo must be an https:// link or an uploaded JPEG, PNG or WebP image';
    }
    if (/\s/.test(s)) return 'Photo must be an https:// link or an uploaded JPEG, PNG or WebP image';
    try {
        const u = new URL(s);
        if (u.protocol !== 'https:' || !u.hostname) return 'Photo must be an https:// link or an uploaded JPEG, PNG or WebP image';
    } catch (e) {
        return 'Photo must be an https:// link or an uploaded JPEG, PNG or WebP image';
    }
    return null;
};

const LABELS = {
    reviewerName: 'Reviewer name',
    gradeLevel: 'Grade level',
    quote: 'Testimonial text',
};

const trimmedString = (body, field, max, errors, value) => {
    const raw = body[field];
    if (typeof raw !== 'string' || raw.trim().length === 0) {
        errors[field] = `${LABELS[field]} is required`;
    } else if (raw.trim().length > max) {
        errors[field] = `${LABELS[field]} must be at most ${max} characters`;
    } else {
        value[field] = raw.trim();
    }
};

// Pure: returns { value, errors }. value is only meaningful when errors is empty.
// validTags is a Set of allowed category tags (`sat` plus the programs in the database).
const validateTestimonial = (body, validTags) => {
    if (!(validTags instanceof Set)) throw new TypeError('validateTestimonial needs a Set of valid category tags');
    const errors = {};
    const value = {};
    if (!isPlainObject(body)) {
        return { value: null, errors: { body: 'The submitted form data is not valid' } };
    }

    // pictureUrl
    const pic = body.pictureUrl;
    if (pic === undefined || pic === null || (typeof pic === 'string' && pic.trim() === '')) {
        value.pictureUrl = null;
    } else if (typeof pic !== 'string') {
        errors.pictureUrl = 'Photo must be an https:// link or an uploaded JPEG, PNG or WebP image';
    } else {
        const p = pic.trim();
        const err = validPicture(p);
        if (err) errors.pictureUrl = err; else value.pictureUrl = p;
    }

    trimmedString(body, 'reviewerName', 80, errors, value);

    if (!ROLES.includes(body.reviewerRole)) {
        errors.reviewerRole = 'Choose Student or Parent/Guardian as the reviewer type';
    } else {
        value.reviewerRole = body.reviewerRole;
    }

    {
        const g = typeof body.gradeLevel === 'string' ? body.gradeLevel.trim() : '';
        if (g === '') errors.gradeLevel = `${LABELS.gradeLevel} is required`;
        else if (GRADE_LEVEL_SET.has(g) || LEGACY_GRADE.test(g)) value.gradeLevel = g;
        else errors.gradeLevel = 'Choose a grade level from the list';
    }

    if (body.isVerified === undefined || body.isVerified === null) {
        value.isVerified = true;
    } else if (typeof body.isVerified !== 'boolean') {
        errors.isVerified = 'Verified must be set to yes or no';
    } else {
        value.isVerified = body.isVerified;
    }

    if (typeof body.reviewDate !== 'string' || !isRealDate(body.reviewDate)) {
        errors.reviewDate = 'Review date must be a valid date';
    } else {
        value.reviewDate = body.reviewDate;
    }

    const cats = body.categories;
    if (!Array.isArray(cats) || cats.length === 0) {
        errors.categories = 'Choose at least one program';
    } else if (!cats.every((c) => typeof c === 'string' && validTags.has(c))) {
        errors.categories = 'One of the selected programs is not recognized';
    } else if (new Set(cats).size !== cats.length) {
        errors.categories = 'Each program can only be selected once';
    } else {
        value.categories = [...cats];
    }

    trimmedString(body, 'quote', 2000, errors, value);

    if (body.rating === undefined || body.rating === null) {
        value.rating = null;
    } else if (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5) {
        errors.rating = 'Rating must be a whole number from 1 to 5';
    } else {
        value.rating = body.rating;
    }

    return { value: Object.keys(errors).length ? null : value, errors };
};

module.exports = { validateTestimonial, ROLES, GRADE_LEVELS };
