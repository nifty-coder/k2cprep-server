const allowedOrigins = [
    'https://k2cprep.com',
    'https://www.k2cprep.com',
    'https://k2cprep-website.web.app',
    'https://ktocprep.com',
    'https://www.ktocprep.com',
    'http://localhost:5173',
    'http://localhost:3000'
];

const corsOptions = {
    origin: function (origin, callback) {
        // Allow requests with no origin (like mobile apps or curl requests)
        if (!origin) return callback(null, true);

        const isAllowed = allowedOrigins.indexOf(origin) !== -1 ||
            origin.endsWith('.onrender.com');

        if (isAllowed) {
            return callback(null, true);
        } else {
            console.error(`CORS blocked for origin: ${origin}`);
            return callback(new Error('Not allowed by CORS'), false);
        }
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true
};

module.exports = { allowedOrigins, corsOptions };
