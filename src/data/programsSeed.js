// Initial programs, copied from client/src/pages/Programs.jsx. SAT Prep stays in client code.
const { validateProgram } = require('../validation/programValidation');

const item = (id, title, description, icon = null, shortLabel = '') => ({ id, title, description, icon, shortLabel });

const SEED_PROGRAMS = [
    {
        id: 'high-school',
        title: 'High School Subjects',
        subtitle: 'Move from "struggling" to "mastering"',
        description: 'Our high school program builds deep conceptual understanding, helping students not just solve problems, but understand the logic behind them. We support students across math, science, and AP Computer Science.',
        tab: 'school-subjects',
        isVisible: true,
        showOnHome: true,
        layout: 'columns',
        theme: 'green',
        icon: 'book-open',
        image: 'math',
        imagePosition: 'right',
        panelTitle: '',
        panelText: '',
        ctaLabel: 'Enquire About High School Subjects',
        groups: [
            {
                id: 'math', name: 'Math', icon: 'calculator',
                items: [
                    item('ap-calculus', 'AP Calculus AB / BC', 'Rigorous preparation for AP Calculus exams and college-level math', null, 'AP Calc AB / BC'),
                    item('ap-precalculus', 'AP Precalculus', 'Functions, trigonometry, and modeling to prepare for the AP exam and calculus'),
                    item('ap-statistics', 'AP Statistics', 'Data analysis, probability, and inference, with preparation for the AP exam'),
                    item('algebra-2', 'Algebra 2', 'Mastering advanced functions, equations, and graphs—the core of the SAT'),
                    item('geometry', 'Geometry', 'Understanding shapes, angles, and proofs to strengthen problem-solving skills')
                ]
            },
            {
                id: 'science', name: 'Science', icon: 'flask',
                items: [
                    item('biology', 'Biology (On-Level, Honors & AP)', 'From cells and genetics to ecosystems'),
                    item('chemistry', 'Chemistry (On-Level, Honors & AP)', 'Atomic structure, reactions, and problem solving'),
                    item('physics', 'Physics (On-Level & AP)', 'Motion, forces, and energy, with the math behind them')
                ]
            },
            {
                id: 'computer-science', name: 'Computer Science', icon: 'code',
                items: [
                    item('ap-csp', 'AP Computer Science Principles', 'Understanding the breadth of computing', null, 'AP CSP'),
                    item('ap-csa', 'AP Computer Science A', 'Ace the Java-based exam and earn college credit', null, 'AP CSA'),
                    item('cloud-computing', 'Cloud Computing', 'Introduction to AWS Fundamentals')
                ]
            }
        ]
    },
    {
        id: 'middle-school',
        title: 'Middle School Math',
        subtitle: 'Build confidence before high school',
        description: 'We help middle schoolers build strong math skills at every grade covering on-level, honors, and GT / accelerated curriculum. Our goal is to ensure students are confident and prepared for high school math challenges.',
        tab: 'school-subjects',
        isVisible: true,
        showOnHome: false,
        layout: 'list',
        theme: 'amber',
        icon: 'graduation-cap',
        image: 'middle-school',
        imagePosition: 'left',
        panelTitle: '',
        panelText: '',
        ctaLabel: 'Enquire About Middle School Math',
        groups: [
            {
                id: 'grades', name: '', icon: null,
                items: [
                    item('math-6', '6th Grade Math', ''),
                    item('math-7', '7th Grade Math', ''),
                    item('math-8', '8th Grade Math (Pre-Algebra / Algebra 1)', '')
                ]
            }
        ]
    },
    {
        id: 'college-application',
        title: 'College Application Support',
        subtitle: 'The final mile. We turn your hard work into a compelling narrative.',
        description: 'Your personal statement is the most critical part of your application. We help students craft unique narratives that capture their essence and resonate with top-tier admissions.',
        tab: 'college-admissions',
        isVisible: true,
        showOnHome: false,
        layout: 'stack',
        theme: 'purple',
        icon: 'file-text',
        image: 'college',
        imagePosition: 'right',
        panelTitle: 'Application Review Service',
        panelText: 'Your grades and scores get you in the door; your essay gets you the acceptance letter.',
        ctaLabel: 'Book an Application Review',
        groups: [
            {
                id: 'services', name: '', icon: null,
                items: [
                    item('personal-statement', 'Personal Statement Strategy', 'Brainstorming unique angles for your Common App essay', 'lightbulb'),
                    item('supplemental-essays', 'Supplemental Essay Review', 'Tailoring responses for specific universities', 'file-text'),
                    item('holistic-polish', 'Holistic Application Polish', 'Ensuring your activities list and resume shine', 'award')
                ]
            }
        ]
    }
];

// Validates every seed program and returns { records, errors }. records is { [id]: storedRecord }.
// Order follows the array order; timestamps come from `nowIso`.
const buildSeedRecords = (nowIso) => {
    const records = {};
    const errors = {};
    SEED_PROGRAMS.forEach((p, order) => {
        const { value, errors: errs } = validateProgram(p);
        if (Object.keys(errs).length) { errors[p.id] = errs; return; }
        if (Object.prototype.hasOwnProperty.call(records, p.id)) { errors[p.id] = { id: 'Duplicate seed id' }; return; }
        records[p.id] = { ...value, order, createdAt: nowIso, updatedAt: nowIso };
    });
    return { records, errors };
};

module.exports = { SEED_PROGRAMS, buildSeedRecords };
