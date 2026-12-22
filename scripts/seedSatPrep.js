// Seeds /programs/sat-prep from src/data/satPrepSeed.js, only when it does not exist.
//   npm run seed:sat              writes (when absent)
//   npm run seed:sat -- --dry-run validates and prints, never touches the database
// Prints ids and counts only, never config values. Exits non-zero on failure.
const path = require('path');
const { buildSeedRecord } = require('../src/data/satPrepSeed');
const { withTimeout } = require('../src/lib/dbHelpers');
const { SAT_PREP_PATH } = require('../src/lib/dbPaths');
const { LEGACY_PATH } = require('./migrateSatPrep');

// Returns the exit code. db is only used when dryRun is false.
const seedSatPrep = async ({ dryRun, db, now = () => new Date(), log = () => { } }) => {
    const { record, errors } = buildSeedRecord(now().toISOString());
    if (Object.keys(errors).length) {
        log(`Seed invalid: ${JSON.stringify(errors)}`);
        return 1;
    }
    log(`Seed is valid: ${record.plans.length} plan(s), ${record.options.length} option(s), ${record.rows.length} row(s), ${record.highlights.length} highlight(s), ${record.addOns.length} add-on(s)`);
    log(`  plans: ${record.plans.map((p) => p.id).join(', ')}`);
    if (dryRun) {
        log('Dry run: the database was not touched.');
        return 0;
    }

    // Seeding next to unmigrated data would hide it from the site and block the migration.
    const legacy = await withTimeout(db.ref(LEGACY_PATH).once('value'), 15000);
    if (legacy.val() !== null) {
        log('/satPrep exists: run `npm run migrate:sat` instead. Nothing was changed.');
        return 0;
    }

    let wasEmpty = false;
    const result = await withTimeout(db.ref(SAT_PREP_PATH).transaction((current) => {
        // A stale null first run is safe: the server rejects the write and retries with the real value.
        wasEmpty = current === null;
        return wasEmpty ? record : undefined;
    }), 15000);
    if (!result.committed || !wasEmpty) {
        log('/programs/sat-prep already exists: nothing was changed.');
        return 0;
    }
    log('Wrote /programs/sat-prep.');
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
        code = await seedSatPrep({ dryRun, db, log: (l) => console.log(l) });
    } catch (error) {
        console.error('Seeding failed:', error && error.code ? error.code : (error && error.message === 'Database timeout' ? 'timeout' : 'unknown error'));
        code = 1;
    }
    return code;
};

if (require.main === module) {
    main().then((code) => process.exit(code), () => process.exit(1));
}

module.exports = { seedSatPrep };
