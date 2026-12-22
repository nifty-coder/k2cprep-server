// Replaces the add-ons of /programs/sat-prep (and their heading) with the ones in src/data/satPrepSeed.js.
//   npm run update:sat-addons              writes, leaving every other field as it is
//   npm run update:sat-addons -- --dry-run reads and reports, writes nothing
// Changes nothing when the record is absent or the result would be invalid. Never prints config values.
const path = require('path');
const { withTimeout } = require('../src/lib/dbHelpers');
const { validateSatPrep } = require('../src/validation/satPrepValidation');
const { isPlainObject, toList } = require('../src/validation/programValidation');
const { SEED_SAT_PREP } = require('../src/data/satPrepSeed');
const { SAT_PREP_PATH } = require('../src/lib/dbPaths');
const { nextStamp } = require('../src/lib/timestamps');

const titles = (record) => toList(record.addOns).map((a) => (a && a.title) || '(untitled)').join(' | ') || '(none)';

// Returns { next } or { problem } for the stored record.
const buildUpdate = (current, now) => {
    if (!isPlainObject(current)) return { problem: 'The stored record is in an unexpected format, nothing was changed.' };
    const next = {
        ...current,
        addOnsHeading: SEED_SAT_PREP.addOnsHeading,
        addOns: structuredClone(SEED_SAT_PREP.addOns),
        updatedAt: nextStamp(current.updatedAt, now)
    };
    const { errors } = validateSatPrep(next);
    if (Object.keys(errors).length) {
        return { problem: `The updated record would not be valid, nothing was changed. Problem fields: ${Object.keys(errors).join(', ')}` };
    }
    return { next };
};

// Returns the exit code.
const updateSatAddOns = async ({ dryRun, db, now = () => new Date(), log = () => { } }) => {
    const missing = '/programs/sat-prep does not exist: nothing was changed.';
    const stored = (await withTimeout(db.ref(SAT_PREP_PATH).once('value'), 15000)).val();
    if (stored === null) {
        log(missing);
        return 1;
    }
    let previous = stored;
    let outcome = buildUpdate(stored, now);
    if (outcome.problem) {
        log(outcome.problem);
        return 1;
    }

    if (!dryRun) {
        const result = await withTimeout(db.ref(SAT_PREP_PATH).transaction((current) => {
            // A null first run may just be an empty local cache: return null so the server forces a retry.
            if (current === null) { outcome = { problem: missing }; return null; }
            previous = current;
            outcome = buildUpdate(current, now);
            return outcome.next;
        }), 15000);
        if (outcome.problem || !result.committed) {
            log(outcome.problem || 'The record was not updated.');
            return 1;
        }
    }

    log(`Old add-ons: ${titles(previous)}`);
    log(`New add-ons: ${titles(outcome.next)}`);
    log(dryRun ? 'Dry run: nothing was written.' : 'Updated the add-ons of /programs/sat-prep.');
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
        return await updateSatAddOns({ dryRun, db: getFirebase().db, log: (l) => console.log(l) });
    } catch (error) {
        console.error('Update failed:', error && error.code ? error.code : (error && error.message === 'Database timeout' ? 'timeout' : 'unknown error'));
        return 1;
    }
};

if (require.main === module) {
    main().then((code) => process.exit(code), () => process.exit(1));
}

module.exports = { updateSatAddOns };
