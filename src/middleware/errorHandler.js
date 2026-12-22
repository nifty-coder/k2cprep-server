// Body parser failures (too large, malformed) as JSON in the usual envelope.
// Mounted at the end of each router that parses its own body.
const bodyErrorHandler = (err, req, res, next) => {
    if (err && err.type === 'entity.too.large') return res.status(413).json({ status: "error", message: "The submitted data is too large" });
    if (err && (err.type === 'entity.parse.failed' || err.type === 'encoding.unsupported' || err.type === 'charset.unsupported')) {
        return res.status(400).json({ status: "error", message: "The submitted data is not valid JSON" });
    }
    return next(err);
};

module.exports = { bodyErrorHandler };
