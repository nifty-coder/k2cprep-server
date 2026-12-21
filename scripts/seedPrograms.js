// Seeds /programs from src/data/programsSeed.js, only when it holds no programs (the sat-prep record does not count).
//   npm run seed:programs              writes (when empty)
//   npm run seed:programs -- --dry-run validates and prints, never touches the database
// Prints ids and counts only, never config values. Exits non-zero on failure.
const path = require('path');
const { buildSeedRecords } = require('../src/data/programsSeed');
const { withTimeout } = require('../src/lib/dbHelpers');
const { SAT_PREP_KEY } = require('../src/validation/programValidation');
const { PROGRAMS_PATH } = require('../src/lib/dbPaths');

const summarize = (records) =>
    Object.keys(records).map((id) => {
        const r = records[id];
        const items = r.groups.reduce((n, g) => n + g.items.length, 0);
        return `  ${id}: order ${r.order}, ${r.groups.length} group(s), ${items} item(s)`;
    });

// Returns { code, lines }. db is only used when dryRun is false.
const seedPrograms = async ({ dryRun, db, now = () => new Date(), log = () => { } }) => {
    const { records, errors } = buildSeedRecords(now().toISOString());
    if (Object.keys(errors).length) {
        for (const id of Object.keys(errors)) log(`Seed invalid: ${id}: ${JSON.stringify(errors[id])}`);
        return 1;
    }
    log(`Seed is valid: ${Object.keys(records).length} program(s)`);
    for (const line of summarize(records)) log(line);
    if (dryRun) {
        log('Dry run: the database was not touched.');
        return 0;
    }

    let wasEmpty = false;
    const result = await withTimeout(db.ref(PROGRAMS_PATH).transaction((current) => {
        // A stale null first run is safe: the server rejects the write and retries with the real value.
        const empty = current === null || (typeof current === 'object' && Object.keys(current).every((k) => k === SAT_PREP_KEY));
        wasEmpty = empty;
        if (!empty) return undefined;
        return current && current[SAT_PREP_KEY] !== undefined ? { ...records, [SAT_PREP_KEY]: current[SAT_PREP_KEY] } : records;
    }), 15000);
    if (!result.committed || !wasEmpty) {
        log('/programs is not empty: nothing was changed.');
        return 0;
    }
    log(`Wrote ${Object.keys(records).length} program(s) to /programs: ${Object.keys(records).join(', ')}`);
    return 0;
};

const main = async () => {
    const dryRun = process.argv.includes('--dry-run');
    let code = 1;
    try {
        let db = null;
        if (!dryRun) {
            // Only real runs load the environment; a dry run needs nothing from it.
            require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
            const { getFirebase, isConfigured } = require('../src/config/firebase');
            if (!isConfigured()) {
                console.error('Firebase is not configured (see the server environment).');
                return 1;
            }
            db = getFirebase().db;
        }
        code = await seedPrograms({ dryRun, db, log: (l) => console.log(l) });
    } catch (error) {
        console.error('Seeding failed:', error && error.code ? error.code : (error && error.message === 'Database timeout' ? 'timeout' : 'unknown error'));
        code = 1;
    }
    return code;
};

if (require.main === module) {
    main().then((code) => process.exit(code), () => process.exit(1));
}

module.exports = { seedPrograms };
