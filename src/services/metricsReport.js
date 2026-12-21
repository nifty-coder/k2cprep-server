// Turns the stored daily counters into the admin report (no I/O).
const { METRIC_TYPES, DEVICES, keyPath, keyHost } = require('../validation/metricsValidation');

const DAY_MS = 24 * 60 * 60 * 1000;

const dayOf = (date) => date.toISOString().slice(0, 10);
const daysBefore = (date, n) => dayOf(new Date(date.getTime() - n * DAY_MS));
const node = (v) => (v !== null && typeof v === 'object' ? v : {});
const count = (v) => (Number.isFinite(v) ? v : 0);

// Adds up { key: number } maps into `into` (a Map).
const addCounts = (into, from) => {
    for (const [key, n] of Object.entries(node(from))) into.set(key, (into.get(key) || 0) + count(n));
};
const ranked = (counts, toEntry, field) =>
    [...counts].map(([key, n]) => toEntry(key, n)).sort((a, b) => b[field] - a[field]);

const buildReport = ({ days, today, daily, labels, errors }) => {
    const series = [];
    const totals = Object.fromEntries(METRIC_TYPES.map((t) => [t, 0]));
    const pages = new Map();
    const referrers = new Map();
    const devices = new Map(DEVICES.map((d) => [d, 0]));
    const planContacts = new Map();

    for (let i = days - 1; i >= 0; i -= 1) {
        const day = daysBefore(today, i);
        const record = node(node(daily)[day]);
        const entry = { day };
        for (const t of METRIC_TYPES) {
            entry[t] = count(node(record.totals)[t]);
            totals[t] += entry[t];
        }
        series.push(entry);
        addCounts(pages, record.pages);
        addCounts(referrers, record.referrers);
        addCounts(devices, record.devices);
        addCounts(planContacts, record.planContacts);
    }

    const labelOf = (key) => (Object.prototype.hasOwnProperty.call(node(labels), key) ? labels[key] : key);
    return {
        days,
        from: series[0].day,
        to: series[series.length - 1].day,
        series,
        totals,
        pages: ranked(pages, (k, views) => ({ path: keyPath(k), views }), 'views'),
        referrers: ranked(referrers, (k, views) => ({ host: keyHost(k), views }), 'views').slice(0, 20),
        devices: Object.fromEntries(DEVICES.map((d) => [d, devices.get(d)])),
        planContacts: ranked(planContacts, (k, clicks) => ({ label: labelOf(k), clicks }), 'clicks'),
        errors: Object.values(node(errors))
            .filter((e) => e && typeof e === 'object')
            .map((e) => ({ message: e.message, path: e.path, count: count(e.count), firstSeen: e.firstSeen, lastSeen: e.lastSeen }))
            .sort((a, b) => String(b.lastSeen).localeCompare(String(a.lastSeen)))
            .slice(0, 50)
    };
};

module.exports = { buildReport, dayOf, daysBefore, node, count };
