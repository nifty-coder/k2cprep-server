// In-memory stand-in for the parts of the Realtime Database used by the routes (tests only).
const clone = (v) => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));

const prune = (v) => {
    if (v === null || typeof v !== 'object') return v;
    for (const k of Object.keys(v)) {
        v[k] = prune(v[k]);
        if (v[k] === null || (typeof v[k] === 'object' && Object.keys(v[k]).length === 0)) delete v[k];
    }
    return v;
};

// Mimics RTDB reads: an object whose keys are integers and that is at least half full becomes an array.
const toRtdb = (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(toRtdb);
    const keys = Object.keys(v);
    const out = {};
    for (const k of keys) out[k] = toRtdb(v[k]);
    if (keys.length && keys.every((k) => /^(0|[1-9]\d*)$/.test(k))) {
        const max = Math.max(...keys.map(Number));
        if (max < 2 * keys.length) {
            const arr = new Array(max + 1).fill(null);
            for (const k of keys) arr[Number(k)] = out[k];
            return arr;
        }
    }
    return out;
};

// Writes store arrays as objects keyed by index, skipping holes.
const fromRtdb = (v) => {
    if (v === null || typeof v !== 'object') return v;
    const out = {};
    const entries = Array.isArray(v) ? v.map((x, i) => [String(i), x]) : Object.entries(v);
    for (const [k, x] of entries) if (x !== null && x !== undefined) out[k] = fromRtdb(x);
    return out;
};

const snap = (value, key) => ({ key, val: () => clone(toRtdb(value)), exists: () => value !== null && value !== undefined });

// options: staleFirstRun (transactions first see null, like an empty local cache),
// hang (promises never resolve), onTransaction (callback per transaction path).
class FakeDb {
    constructor(initial = {}, options = {}) {
        this.root = fromRtdb(clone(initial)) || {};
        this.options = options;
        this.writes = 0;
        this.pushCount = 0;
    }

    get(path) {
        let cur = this.root;
        for (const part of path.split('/').filter(Boolean)) {
            if (cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, part)) return null;
            cur = cur[part];
        }
        return cur === undefined ? null : cur;
    }

    set(path, value) {
        const parts = path.split('/').filter(Boolean);
        this.writes += 1;
        if (!parts.length) { this.root = prune(fromRtdb(clone(value)) || {}); return; }
        let cur = this.root;
        for (const part of parts.slice(0, -1)) {
            if (cur[part] === null || typeof cur[part] !== 'object') cur[part] = {};
            cur = cur[part];
        }
        const last = parts[parts.length - 1];
        if (value === null || value === undefined) delete cur[last]; else cur[last] = fromRtdb(clone(value));
        prune(this.root);
    }

    ref(path = '') {
        const db = this;
        const never = () => new Promise(() => { });
        return {
            key: path.split('/').filter(Boolean).pop() || null,
            once: () => (db.options.hang ? never() : Promise.resolve(snap(db.get(path), path))),
            set: (v) => (db.options.hang ? never() : Promise.resolve(db.set(path, v))),
            push: () => {
                db.pushCount += 1;
                return db.ref(`${path}/-push${db.pushCount}`);
            },
            transaction: (fn) => {
                if (db.options.hang) return never();
                const real = db.get(path);
                let attempt = db.options.staleFirstRun && real !== null ? fn(null) : fn(clone(toRtdb(real)));
                if (db.options.staleFirstRun && real !== null) {
                    // The server compares against its real value, sees a mismatch and re-runs the handler.
                    attempt = fn(clone(toRtdb(real)));
                }
                if (attempt === undefined) return Promise.resolve({ committed: false, snapshot: snap(real, path) });
                db.set(path, attempt);
                return Promise.resolve({ committed: true, snapshot: snap(db.get(path), path) });
            }
        };
    }
}

module.exports = { FakeDb };
