// Moves the SAT Prep record from /satPrep to /programs/sat-prep.
//   npm run migrate:sat              copies (validated), then removes /satPrep
//   npm run migrate:sat -- --dry-run reads and reports, writes nothing
// Does nothing when /satPrep is absent or /programs/sat-prep already exists. Never prints config values.
const path = require('path');
const { withTimeout } = require('../src/lib/dbHelpers');
const { validateSatPrep } = require('../src/validation/satPrepValidation');
const { isPlainObject } = require('../src/validation/programValidation');
const { SAT_PREP_PATH } = require('../src/lib/dbPaths');

const LEGACY_PATH = 'satPrep';

// Returns the exit code.
const migrateSatPrep = async ({ dryRun, db, log = () => { } }) => {
    const read = async (p) => (await withTimeout(db.ref(p).once('value'), 15000)).val();
    const legacy = await read(LEGACY_PATH);
    if (legacy === null) {
        log('/satPrep does not exist: nothing to migrate.');
        return 0;
    }
    const bothExist = 'Both /satPrep and /programs/sat-prep exist: nothing was changed. Compare them and remove /satPrep by hand.';
    if (await read(SAT_PREP_PATH) !== null) {
        log(bothExist);
        return 0;
    }
    const { value, errors } = validateSatPrep(legacy);
    if (Object.keys(errors).length) {
        log(`/satPrep is not valid, nothing was changed. Problem fields: ${Object.keys(errors).join(', ')}`);
        return 1;
    }
    if (dryRun) {
        log('Dry run: would copy /satPrep to /programs/sat-prep and remove /satPrep. Nothing was written.');
        return 0;
    }

    const record = { ...value };
    for (const key of ['createdAt', 'updatedAt']) {
        if (isPlainObject(legacy) && typeof legacy[key] === 'string') record[key] = legacy[key];
    }
    let wasAbsent = false;
    const result = await withTimeout(db.ref(SAT_PREP_PATH).transaction((current) => {
        // A stale null first run is safe: the server rejects the write and retries with the real value.
        wasAbsent = current === null;
        return wasAbsent ? record : undefined;
    }), 15000);
    if (!result.committed || !wasAbsent) {
        log(bothExist);
        return 0;
    }
    await withTimeout(db.ref(LEGACY_PATH).set(null), 15000);
    log('Moved /satPrep to /programs/sat-prep.');
    return 0;
};

const main = async () => {
    const dryRun = process.argv.includes('--dry-run');
    try {
        require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
        const { getFirebase, isConfigured } = require('../src/config/firebase');
        if (!isConfigured()) {
            console.error('Firebase is not configured (see the server environment).');
            return 1;
        }
        return await migrateSatPrep({ dryRun, db: getFirebase().db, log: (l) => console.log(l) });
    } catch (error) {
        console.error('Migration failed:', error && error.code ? error.code : (error && error.message === 'Database timeout' ? 'timeout' : 'unknown error'));
        return 1;
    }
};

if (require.main === module) {
    main().then((code) => process.exit(code), () => process.exit(1));
}

module.exports = { migrateSatPrep, LEGACY_PATH };
