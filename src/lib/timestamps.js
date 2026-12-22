// Timestamp that is always later than the previous updatedAt, so a stale editor can never match it.
const nextStamp = (prev, now) => {
    let t = now().getTime();
    const p = Date.parse(prev);
    if (Number.isFinite(p) && t <= p) t = p + 1;
    return new Date(t).toISOString();
};

module.exports = { nextStamp };
