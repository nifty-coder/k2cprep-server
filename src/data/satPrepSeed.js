// Initial SAT Prep record, copied from client/src/constants/satPlans.js and the SAT tab of Programs.jsx.
const { validateSatPrep } = require('../validation/satPrepValidation');

const ROWS = [
    ['best-for', 'Best For'],
    ['timeline', 'Timeline'],
    ['batch-size', 'Batch Size'],
    ['live-classes', 'Live Classes'],
    ['tests', 'Tests & Worksheets'],
    ['desmos', 'Desmos Strategies'],
    ['reviews', '1-on-1 Reviews'],
    ['platform', 'Platform Access'],
    ['material', 'Study Material']
];

const DESMOS = '✓ Included';
const ADD_ON_REVIEWS = 'Add-on ($40/hr)';
const STUDY_MATERIAL = 'Included (Concept & strategy decks, elimination techniques)';

// `entries` are in ROWS order; an array is one line per element.
const option = (price, entries) => ({
    price,
    cells: Object.fromEntries(ROWS.map(([id], i) => [id, [].concat(entries[i])]))
});

const plan = (id, name, full, single, { badge = null, highlighted = false } = {}) =>
    ({ id, name, badge, highlighted, ctaLabel: 'Contact', values: { full, single } });

const SEED_SAT_PREP = {
    title: 'SAT Prep: The K2C Flagship',
    subtitle: 'Our signature program designed to maximize score improvements',
    highlights: [
        { icon: 'users', title: 'Small Batches', text: 'As few as 7 students per class' },
        { icon: 'brain', title: 'Concept Mastery', text: 'We teach the "Why," not just the "How"' },
        { icon: 'target', title: 'Rigorous Practice', text: 'Quizzes and full-length tests' }
    ],
    options: [
        { id: 'full', name: 'Full SAT', detail: '(Math + Reading & Writing)' },
        { id: 'single', name: 'Single Subject', detail: '(Math or Reading & Writing)' }
    ],
    rows: ROWS.map(([id, label]) => ({ id, label })),
    plans: [
        plan('comprehensive-plus', 'Comprehensive Plus',
            option('$2,500', [
                'First-time test takers wanting full prep plus 1-on-1 test reviews',
                '6–12 months (covers multiple SAT attempts)',
                'Up to 7 students',
                ['20 classes', '(2 hrs each • 40 hrs total)'],
                '15 full-length practice tests + skill-based worksheets',
                DESMOS,
                'Included: 12 K2C tests, 4 Bluebook tests & College Board worksheets',
                '1 Year',
                STUDY_MATERIAL
            ]),
            option('$1,400', [
                'First-time test takers wanting single subject prep plus 1-on-1 test reviews',
                '3–6 months (covers multiple SAT attempts)',
                'Up to 7 students',
                ['10 classes', '(2 hrs each • 20 hrs total)'],
                '15 single-subject practice tests',
                DESMOS,
                'Included: 6 K2C tests, 2 Bluebook tests & College Board worksheets',
                '1 Year',
                STUDY_MATERIAL
            ])),
        plan('comprehensive', 'Comprehensive',
            option('$1,800', [
                'First-time test takers building complete Math and Reading & Writing foundations',
                '6–12 months (covers multiple SAT attempts)',
                'Up to 7 students',
                ['20 classes', '(2 hrs each • 40 hrs total)'],
                '15 full-length practice tests + skill-based worksheets',
                DESMOS,
                ADD_ON_REVIEWS,
                '1 Year',
                STUDY_MATERIAL
            ]),
            option('$1,050', [
                'First-time test takers building complete Math or Reading & Writing foundations',
                '3–6 months (covers multiple SAT attempts)',
                'Up to 7 students',
                ['10 classes', '(2 hrs each • 20 hrs total)'],
                '15 single-subject practice tests',
                DESMOS,
                ADD_ON_REVIEWS,
                '1 Year',
                STUDY_MATERIAL
            ])),
        plan('accelerated', 'Accelerated',
            option('$1,250', [
                '1300+ baselines targeting 1400–1500+ through speed and advanced strategies',
                '2–4 months before test day',
                'Up to 15 students',
                ['12 classes', '(2 hrs each • 24 hrs total)'],
                '15 full-length practice tests + skill-based worksheets',
                DESMOS,
                ADD_ON_REVIEWS,
                '3 Months',
                STUDY_MATERIAL
            ]),
            option('$750', [
                '1300+ baselines targeting 1400–1500+ through single subject speed and strategies',
                '1–2 months before test day',
                'Up to 15 students',
                ['6 classes', '(2 hrs each • 12 hrs total)'],
                '15 single-subject practice tests',
                DESMOS,
                ADD_ON_REVIEWS,
                '3 Months',
                STUDY_MATERIAL
            ]),
            { badge: { text: 'Enrolling Now', color: 'amber' } }),
        plan('strategy-workshops', 'Strategy Workshops',
            option('$750', [
                'Self-studiers and retakers needing a quick tune-up on test-day techniques and pacing',
                '1–2 months before test day',
                'Up to 15 students',
                ['4 classes', '(2.5 hrs each • 10 hrs total)'],
                '1 Practice Test',
                DESMOS,
                ADD_ON_REVIEWS,
                'None',
                'Not included'
            ]),
            option('$450', [
                'Self-studiers and retakers needing a quick tune-up on single subject techniques and pacing',
                '1–2 months before test day',
                'Up to 15 students',
                ['2 classes', '(2.5 hrs each • 5 hrs total)'],
                '1 Practice Test',
                DESMOS,
                ADD_ON_REVIEWS,
                'None',
                'Not included'
            ]))
    ],
    premium: { isVisible: true, title: 'SAT Premium Package', detail: '1-on-1 Tutoring', priceText: 'Contact for Price' },
    addOnsHeading: 'Additional Prep Options',
    addOns: [
        {
            title: '1-on-1 Data-Driven Test Reviews',
            prices: ['$40 / Hour'],
            description: 'Our digital platform tracks time per question, answer changes, and revisits so every 1-on-1 session targets exact score leaks:',
            points: [
                { label: 'Incorrect Answers', text: 'Reteach missing foundational concepts.' },
                { label: 'Fast Correct (<10 sec)', text: 'Verify true mastery rather than lucky guesses.' },
                { label: 'Slow Correct (>120 sec)', text: 'Teach faster strategies and pacing shortcuts.' },
                { label: 'Changed Answers', text: 'Sharpen elimination and reduce second-guessing.' },
                { label: 'Revisited Questions', text: 'Build confidence on topics causing hesitation.' }
            ]
        },
        {
            title: 'Digital SAT Practice Bundle',
            prices: ['$100 for 3 Months', '$250 for 12 Months'],
            description: 'Full independent access to the K2C Prep digital testing environment:',
            points: [
                { label: '12 Full-Length Digital Practice Tests', text: 'Mimics the official College Board Bluebook interface and timing.' },
                { label: 'Skill-Based Worksheets', text: 'Targeted drills organized by math and reading/writing topic.' },
                { label: 'Question-Level Analytics', text: 'Automated tracking of time spent, answer changes, and revisits.' },
                { label: 'Performance Dashboard', text: 'Clear breakdown of strengths, weaknesses, and score trends.' }
            ]
        }
    ]
};

// Validates the seed and returns { record, errors }. record is null when invalid.
const buildSeedRecord = (nowIso) => {
    const { value, errors } = validateSatPrep(SEED_SAT_PREP);
    return { record: value && { ...value, createdAt: nowIso, updatedAt: nowIso }, errors };
};

module.exports = { SEED_SAT_PREP, buildSeedRecord };
