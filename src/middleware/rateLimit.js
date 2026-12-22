// In-memory limiter for the public metrics event route.

// Per minute. `total` caps all visitors together, because the client address can be forged.
const RATE = { perIp: 60, errors: 20, total: 600 };

// The address is only used as an in-memory rate limit key. Behind a proxy the socket address is the proxy's.
const clientAddress = (req) => {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return forwarded || req.socket.remoteAddress || 'unknown';
};

// Fixed one-minute window, forgotten when the next one starts.
const createLimiter = (now) => {
    let minute = null;
    let total = 0;
    let errors = 0;
    const perIp = new Map();
    return (address, type) => {
        const current = Math.floor(now().getTime() / 60000);
        if (current !== minute) {
            minute = current;
            total = 0;
            errors = 0;
            perIp.clear();
        }
        const used = perIp.get(address) || 0;
        if (used >= RATE.perIp || total >= RATE.total || (type === 'js_error' && errors >= RATE.errors)) return false;
        perIp.set(address, used + 1);
        total += 1;
        if (type === 'js_error') errors += 1;
        return true;
    };
};

module.exports = { RATE, clientAddress, createLimiter };
