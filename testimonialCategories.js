const TAXONOMY = [
    { slug: 'sat', label: 'SAT', children: [] },
    {
        slug: 'high-school', label: 'High School Subjects', children: [
            { slug: 'high-school/ap-calculus', label: 'AP Calculus AB / BC' },
            { slug: 'high-school/ap-precalculus', label: 'AP Precalculus' },
            { slug: 'high-school/ap-statistics', label: 'AP Statistics' },
            { slug: 'high-school/geometry', label: 'Geometry' },
            { slug: 'high-school/algebra-2', label: 'Algebra 2' },
            { slug: 'high-school/biology', label: 'Biology (Regular, Honors & AP)' },
            { slug: 'high-school/chemistry', label: 'Chemistry (Regular, Honors & AP)' },
            { slug: 'high-school/physics', label: 'Physics (Regular, Honors & AP)' },
            { slug: 'high-school/ap-csp', label: 'AP Computer Science Principles' },
            { slug: 'high-school/ap-csa', label: 'AP Computer Science A' }
        ]
    },
    {
        slug: 'middle-school', label: 'Middle School Math', children: [
            { slug: 'middle-school/math-6', label: '6th Grade Math' },
            { slug: 'middle-school/math-7', label: '7th Grade Math' },
            { slug: 'middle-school/math-8', label: 'Math 8 (Pre-Algebra)' },
            { slug: 'middle-school/algebra-1', label: 'Algebra 1 (8th Grade)' }
        ]
    },
    {
        slug: 'computer-science', label: 'Computer Science', children: [
            { slug: 'computer-science/cloud-computing', label: 'Cloud Computing' },
            { slug: 'computer-science/python', label: 'Python Programming' }
        ]
    },
    {
        slug: 'college-application', label: 'College Application Support', children: [
            { slug: 'college-application/personal-statement', label: 'Personal Statement Strategy' },
            { slug: 'college-application/supplemental-essays', label: 'Supplemental Essay Review' },
            { slug: 'college-application/holistic-polish', label: 'Holistic Application Polish' }
        ]
    }
];

const VALID_SLUGS = new Set();
for (const group of TAXONOMY) {
    VALID_SLUGS.add(group.slug);
    for (const child of group.children) VALID_SLUGS.add(child.slug);
}

// A tag matches the selected slug if equal, or if it is a child of the selected parent.
const matchesCategory = (tag, selected) =>
    tag === selected || tag.startsWith(selected + '/');

const testimonialMatchesCategory = (categories, selected) =>
    Array.isArray(categories) && categories.some((tag) => matchesCategory(tag, selected));

module.exports = { TAXONOMY, VALID_SLUGS, matchesCategory, testimonialMatchesCategory };
