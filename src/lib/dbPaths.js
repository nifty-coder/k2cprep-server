// Realtime Database locations shared by the routes and the maintenance scripts.
const { SAT_PREP_KEY } = require('../validation/programValidation');

const PROGRAMS_PATH = 'programs';
const SAT_PREP_PATH = `${PROGRAMS_PATH}/${SAT_PREP_KEY}`;
const TESTIMONIALS_PATH = 'testimonials';

module.exports = { PROGRAMS_PATH, SAT_PREP_PATH, TESTIMONIALS_PATH };
