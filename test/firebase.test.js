const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync } = require('node:crypto');
const { getFirebase, isConfigured, resetFirebase } = require('../src/config/firebase');

const KEYS = ['FIREBASE_SERVICE_ACCOUNT', 'FIREBASE_DATABASE_URL', 'FIREBASE_DATABASE_EMULATOR_HOST', 'GCLOUD_PROJECT'];
const DB_URL = 'https://demo-k2c-test-default-rtdb.firebaseio.com';

const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' }
});
const account = JSON.stringify({
    type: 'service_account',
    project_id: 'demo-k2c-test',
    private_key: privateKey,
    client_email: 'test@demo-k2c-test.iam.gserviceaccount.com'
});

const setEnv = (vars) => {
    for (const k of KEYS) delete process.env[k];
    Object.assign(process.env, vars);
};

test.beforeEach(async () => { await resetFirebase(); setEnv({}); });
test.after(async () => { await resetFirebase(); setEnv({}); });

test('raw JSON service account configures', () => {
    setEnv({ FIREBASE_SERVICE_ACCOUNT: account, FIREBASE_DATABASE_URL: DB_URL });
    assert.equal(isConfigured(), true);
    const { db, auth } = getFirebase();
    assert.equal(typeof db.ref, 'function');
    assert.equal(typeof auth.verifyIdToken, 'function');
});

test('base64 JSON service account configures', () => {
    setEnv({
        FIREBASE_SERVICE_ACCOUNT: Buffer.from(account).toString('base64'),
        FIREBASE_DATABASE_URL: DB_URL
    });
    assert.equal(isConfigured(), true);
});

test('missing values report not configured without throwing', () => {
    assert.equal(isConfigured(), false);
});

test('missing database URL or service account is not configured', async () => {
    setEnv({ FIREBASE_SERVICE_ACCOUNT: account });
    assert.equal(isConfigured(), false);
    await resetFirebase();
    setEnv({ FIREBASE_DATABASE_URL: DB_URL });
    assert.equal(isConfigured(), false);
});

test('malformed service account is not configured', async () => {
    for (const bad of ['not json', '{"a":1}', '{broken', Buffer.from('nope').toString('base64')]) {
        await resetFirebase();
        setEnv({ FIREBASE_SERVICE_ACCOUNT: bad, FIREBASE_DATABASE_URL: DB_URL });
        assert.equal(isConfigured(), false, bad);
    }
});

test('emulator mode initializes with only GCLOUD_PROJECT', () => {
    setEnv({
        FIREBASE_DATABASE_EMULATOR_HOST: '127.0.0.1:1',
        FIREBASE_DATABASE_URL: 'http://127.0.0.1:1?ns=demo-k2c-test',
        GCLOUD_PROJECT: 'demo-k2c-test'
    });
    assert.equal(isConfigured(), true);
});

test('emulator mode without GCLOUD_PROJECT is not configured', () => {
    setEnv({ FIREBASE_DATABASE_EMULATOR_HOST: '127.0.0.1:1', FIREBASE_DATABASE_URL: 'http://127.0.0.1:1?ns=x' });
    assert.equal(isConfigured(), false);
});
