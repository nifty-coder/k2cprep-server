require('dotenv').config();
const express = require('express');
const nodemailer = require('nodemailer');
const cors = require('cors');
const axios = require('axios');
const { getFirebase, isConfigured } = require('./firebase');
const { DbTimeoutError, withTimeout, makeDbErrorResponse } = require('./dbHelpers');
const { createProgramRouter, defaultJsonExceptPrograms, readValidTags } = require('./programRoutes');
const { createTestimonialRouter } = require('./testimonialRoutes');
const { buildNotification, buildConfirmationText, hasRequiredContactFields } = require('./contactEmail');

const app = express();
const PORT = process.env.PORT || 5001;

// Middleware
const allowedOrigins = [
    'https://k2cprep.com',
    'https://www.k2cprep.com',
    "https://k2cprep-website.web.app",
    "https://ktocprep.com",
    "https://www.ktocprep.com",
    'http://localhost:5173',
    'http://localhost:3000'
];

app.use(cors({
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
}));
// 100 kb JSON limit everywhere except the programs routes, which parse their own (larger) body after auth.
app.use(defaultJsonExceptPrograms());

const createTransporter = async () => {
    try {
        if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
            console.error("Missing SMTP_USER or SMTP_PASS in environment variables");
            return null;
        }

        const transporter = nodemailer.createTransport({
            host: "mail.smtp2go.com",
            port: 2525, // Standard SMTP port, often works better on cloud platforms than 465
            secure: false, // true for 465, false for other ports
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS
            },
            connectionTimeout: 10000,
            greetingTimeout: 10000
        });

        return transporter;
    } catch (error) {
        console.log("Error creating transporter:", error);
        return null;
    }
};

// Routes
app.get('/', (req, res) => {
    res.send('Hello World! Server is running.');
});

app.post('/api/contact', async (req, res) => {
    if (!hasRequiredContactFields(req.body)) {
        return res.status(400).json({ status: "error", message: "Missing required fields" });
    }

    const { name, email, phone, program, message, subcategory } = req.body;

    const transporter = await createTransporter();

    if (!transporter) {
        return res.status(500).json({ status: "error", message: "Failed to create email transporter" });
    }

    // Email to K2C (notification)
    const notification = buildNotification({ name, email, phone, program, message, subcategory });
    const notificationMailOptions = {
        from: process.env.EMAIL_USER,
        to: process.env.RECEIVER_EMAIL || 'info@k2cprep.com',
        subject: notification.subject,
        text: notification.text,
        html: notification.html,
        replyTo: email
    };

    // Email to user (confirmation)
    const confirmationMailOptions = {
        from: process.env.EMAIL_USER,
        to: email,
        subject: 'Thank you for contacting K2C Prep!',
        text: buildConfirmationText({ name, program, subcategory }),
        replyTo: process.env.RECEIVER_EMAIL || 'info@k2cprep.com'
    };

    try {
        // Send notification email to K2C
        await transporter.sendMail(notificationMailOptions);

        // Send confirmation email to user
        await transporter.sendMail(confirmationMailOptions);

        res.status(200).json({ status: "success", message: "Email sent successfully" });
    } catch (error) {
        console.error("Error sending email:", error);
        res.status(500).json({ status: "error", message: "Failed to send email" });
    }
});

app.post('/api/validate-email', async (req, res) => {
    const { email } = req.body;
    const apiKey = process.env.ABSTRACT_API_KEY;

    if (!apiKey) {
        console.error("ABSTRACT_API_KEY is missing in server environment");
        return res.json({ valid: true });
    }

    try {
        const response = await axios.get(`https://emailreputation.abstractapi.com/v1/?api_key=${apiKey}&email=${email}`, {
            timeout: 10000 // 10 second timeout
        });
        const data = response.data;

        if (data.email_deliverability?.status === "undeliverable") {
            return res.json({ valid: false, message: "This email domain does not exist or cannot receive emails." });
        } else if (data.email_quality?.is_disposable === true) {
            return res.json({ valid: false, message: "Please use a permanent email address (no disposable emails)." });
        } else {
            return res.json({ valid: true });
        }
    } catch (error) {
        console.error("Email validation API error (timeout or failure):", error.message);
        // If timeout or any other error occurs, assume email is valid to avoid blocking the user
        return res.json({ valid: true });
    }
});

// ---- Admin auth, programs and testimonials (Firebase Realtime Database) ----
const dbErrorResponse = makeDbErrorResponse('Testimonials');

const notConfiguredResponse = (res) =>
    res.status(503).json({ status: "error", message: "Testimonials service is not configured" });

const requireAdmin = async (req, res, next) => {
    if (!isConfigured()) return notConfiguredResponse(res);

    const header = req.headers.authorization || '';
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (!match) {
        return res.status(401).json({ status: "error", message: "Missing authorization token" });
    }

    let decoded;
    try {
        decoded = await withTimeout(getFirebase().auth.verifyIdToken(match[1]));
    } catch (error) {
        if (error instanceof DbTimeoutError) return dbErrorResponse(res, error, 'auth');
        return res.status(401).json({ status: "error", message: "Invalid or expired token" });
    }

    const admins = (process.env.ADMIN_EMAILS || '')
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
    const email = typeof decoded.email === 'string' ? decoded.email.toLowerCase() : '';

    if (decoded.email_verified !== true || !email || !admins.includes(email)) {
        return res.status(403).json({ status: "error", message: "Not authorized" });
    }

    req.adminEmail = email;
    next();
};

app.get('/api/admin/session', requireAdmin, (req, res) => {
    res.status(200).json({ status: "success", data: { email: req.adminEmail } });
});

const getDb = () => (isConfigured() ? getFirebase().db : null);

app.use('/api', createProgramRouter({ getDb, requireAdmin, withTimeout, DbTimeoutError }));
app.use('/api', createTestimonialRouter({
    getDb,
    requireAdmin,
    withTimeout,
    DbTimeoutError,
    loadValidTags: () => readValidTags(getFirebase().db, withTimeout)
}));

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
