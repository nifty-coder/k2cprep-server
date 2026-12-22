// Builds the Express app. It does not listen or load .env (see server.js).
const express = require('express');
const cors = require('cors');
const { corsOptions } = require('./config/cors');
const { getFirebase, isConfigured } = require('./config/firebase');
const { DbTimeoutError, withTimeout } = require('./lib/dbHelpers');
const { defaultJsonExceptPrograms } = require('./middleware/bodyParsers');
const { requireAdmin } = require('./middleware/requireAdmin');
const { readValidTags } = require('./services/programStore');
const { createRootRouter, createHealthRouter } = require('./routes/health');
const { createContactRouter } = require('./routes/contact');
const { createAdminRouter } = require('./routes/admin');
const { createProgramRouter } = require('./routes/programs');
const { createSatPrepRouter } = require('./routes/satPrep');
const { createTestimonialRouter } = require('./routes/testimonials');
const { createMetricsRouter } = require('./routes/metrics');

const createApp = () => {
    const app = express();

    app.use(cors(corsOptions));
    // 100 kb JSON limit everywhere except the programs, SAT Prep and metrics event routes, which parse their own body.
    app.use(defaultJsonExceptPrograms());

    const getDb = () => (isConfigured() ? getFirebase().db : null);
    const deps = { getDb, requireAdmin, withTimeout, DbTimeoutError };
    const metrics = createMetricsRouter(deps);

    app.use(createRootRouter());
    app.use('/api', createContactRouter({ recordEvent: metrics.recordEvent }));
    app.use('/api', createAdminRouter(deps));
    app.use('/api', createProgramRouter(deps));
    app.use('/api', createSatPrepRouter(deps));
    app.use('/api', metrics);
    app.use('/api', createHealthRouter(deps));
    app.use('/api', createTestimonialRouter({
        ...deps,
        loadValidTags: () => readValidTags(getFirebase().db, withTimeout)
    }));

    return app;
};

module.exports = { createApp };
