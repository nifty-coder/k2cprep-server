require('dotenv').config();
const express = require('express');
const nodemailer = require('nodemailer');
const cors = require('cors');
const axios = require('axios');
const { getFirebase, isConfigured } = require('./firebase');
const { VALID_SLUGS, testimonialMatchesCategory } = require('./testimonialCategories');
const { validateTestimonial, ROLES } = require('./testimonialValidation');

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
app.use(express.json());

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
    const { name, email, phone, program, message } = req.body;

    if (!name || !email || !message) {
        return res.status(400).json({ status: "error", message: "Missing required fields" });
    }

    const transporter = await createTransporter();

    if (!transporter) {
        return res.status(500).json({ status: "error", message: "Failed to create email transporter" });
    }

    // Email to K2C (notification)
    const notificationMailOptions = {
        from: process.env.EMAIL_USER,
        to: process.env.RECEIVER_EMAIL || 'info@k2cprep.com',
        subject: `New Contact Form Submission from ${name} - ${program}`,
        text: `
      Name: ${name}
      Email: ${email}
      Phone: ${phone}
      Program Interest: ${program}
      
      Message:
      ${message}
    `,
        html: `
      <h2>New Contact Form Submission</h2>
      <p><strong>Name:</strong> ${name}</p>
      <p><strong>Email:</strong> ${email}</p>
      <p><strong>Phone:</strong> ${phone}</p>
      <p><strong>Program Interest:</strong> ${program}</p>
      <p><strong>Message:</strong></p>
      <p>${message}</p>
    `,
        replyTo: email
    };

    // Email to user (confirmation)
    const confirmationMailOptions = {
        from: process.env.EMAIL_USER,
        to: email,
        subject: 'Thank you for contacting K2C Prep!',
        text: `Hi ${name},
        
    Thank you for reaching out to K2C Prep! We have received your inquiry about ${program}.
        
    We will review your message and get back to you as soon as possible.
        
    Best regards,
    K2C Prep Team
    `,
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

// ---- Testimonials (Firebase Realtime Database) ----
const DB_TIMEOUT_MS = 10000;
const TESTIMONIALS_PATH = 'testimonials';

class DbTimeoutError extends Error { }

const withTimeout = (promise, ms = DB_TIMEOUT_MS) => {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new DbTimeoutError('Database timeout')), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

const notConfiguredResponse = (res) =>
    res.status(503).json({ status: "error", message: "Testimonials service is not configured" });

const dbErrorResponse = (res, error, action) => {
    if (error instanceof DbTimeoutError) {
        console.error(`Testimonials ${action}: database timed out`);
        return res.status(503).json({
            status: "error",
            message: action === 'list' || action === 'auth'
                ? "The database did not respond in time. Please try again."
                : "The database did not respond in time. Your change may still be applied later, so check before retrying."
        });
    }
    console.error(`Testimonials ${action} failed:`, error && error.code ? error.code : 'unknown error');
    return res.status(503).json({ status: "error", message: "Testimonials service is temporarily unavailable" });
};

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

const toArray = (v) => {
    if (Array.isArray(v)) return v.filter((x) => typeof x === 'string');
    if (v && typeof v === 'object') return Object.values(v).filter((x) => typeof x === 'string');
    return [];
};

const normalizeTestimonial = (id, r) => {
    const rec = r && typeof r === 'object' ? r : {};
    return {
        id,
        pictureUrl: typeof rec.pictureUrl === 'string' ? rec.pictureUrl : null,
        reviewerName: typeof rec.reviewerName === 'string' ? rec.reviewerName : '',
        reviewerRole: rec.reviewerRole === 'Parent/Guardian' ? 'Parent/Guardian' : 'Student',
        gradeLevel: typeof rec.gradeLevel === 'string' ? rec.gradeLevel : '',
        isVerified: rec.isVerified === true,
        reviewDate: typeof rec.reviewDate === 'string' ? rec.reviewDate : '',
        categories: toArray(rec.categories),
        quote: typeof rec.quote === 'string' ? rec.quote : '',
        rating: Number.isInteger(rec.rating) ? rec.rating : null,
        createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : '',
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : ''
    };
};

// Ids that could be unsafe as RTDB paths are treated as "not found".
const isSafeId = (id) =>
    typeof id === 'string' && id.length > 0 && id.length <= 128 &&
    !/[.#$\[\]\/\u0000-\u001f\u007f]/.test(id);

app.get('/api/admin/session', requireAdmin, (req, res) => {
    res.status(200).json({ status: "success", data: { email: req.adminEmail } });
});

app.get('/api/testimonials', async (req, res) => {
    const { category, role } = req.query;
    if (category !== undefined && (typeof category !== 'string' || !VALID_SLUGS.has(category))) {
        return res.status(400).json({ status: "error", message: "Unknown category" });
    }
    if (role !== undefined && (typeof role !== 'string' || !ROLES.includes(role))) {
        return res.status(400).json({ status: "error", message: "Unknown role" });
    }
    if (!isConfigured()) return notConfiguredResponse(res);

    try {
        const snapshot = await withTimeout(getFirebase().db.ref(TESTIMONIALS_PATH).once('value'));
        const raw = snapshot.val() || {};
        let list = Object.keys(raw).map((id) => normalizeTestimonial(id, raw[id]));
        if (category) list = list.filter((t) => testimonialMatchesCategory(t.categories, category));
        if (role) list = list.filter((t) => t.reviewerRole === role);
        list.sort((a, b) =>
            b.reviewDate.localeCompare(a.reviewDate) || b.createdAt.localeCompare(a.createdAt));
        res.status(200).json({ status: "success", data: list });
    } catch (error) {
        dbErrorResponse(res, error, 'list');
    }
});

app.post('/api/testimonials', requireAdmin, async (req, res) => {
    const { value, errors } = validateTestimonial(req.body);
    if (Object.keys(errors).length) {
        return res.status(400).json({ status: "error", message: "Validation failed", errors });
    }

    try {
        const now = new Date().toISOString();
        const ref = getFirebase().db.ref(TESTIMONIALS_PATH).push();
        const record = { ...value, createdAt: now, updatedAt: now };
        await withTimeout(ref.set(record));
        res.status(201).json({ status: "success", data: normalizeTestimonial(ref.key, record) });
    } catch (error) {
        dbErrorResponse(res, error, 'create');
    }
});

app.put('/api/testimonials/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    if (!isSafeId(id)) {
        return res.status(404).json({ status: "error", message: "Testimonial not found" });
    }
    const { value, errors } = validateTestimonial(req.body);
    if (Object.keys(errors).length) {
        return res.status(400).json({ status: "error", message: "Validation failed", errors });
    }

    try {
        const ref = getFirebase().db.ref(`${TESTIMONIALS_PATH}/${id}`);
        const now = new Date().toISOString();
        const result = await withTimeout(ref.transaction((current) => {
            // The first run may see a null local cache; returning null is a no-op that
            // forces a retry with the real server value if the record exists.
            if (current === null || typeof current !== 'object') return null;
            const createdAt = typeof current.createdAt === 'string' ? current.createdAt : now;
            return { ...value, createdAt, updatedAt: now };
        }));
        if (!result.committed || !result.snapshot.exists()) {
            return res.status(404).json({ status: "error", message: "Testimonial not found" });
        }
        res.status(200).json({ status: "success", data: normalizeTestimonial(id, result.snapshot.val()) });
    } catch (error) {
        dbErrorResponse(res, error, 'update');
    }
});

app.delete('/api/testimonials/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    if (!isSafeId(id)) {
        return res.status(404).json({ status: "error", message: "Testimonial not found" });
    }

    try {
        const ref = getFirebase().db.ref(`${TESTIMONIALS_PATH}/${id}`);
        let existed = false;
        await withTimeout(ref.transaction((current) => {
            existed = current !== null;
            return null;
        }));
        if (!existed) {
            return res.status(404).json({ status: "error", message: "Testimonial not found" });
        }
        res.status(200).json({ status: "success", message: "Testimonial deleted" });
    } catch (error) {
        dbErrorResponse(res, error, 'delete');
    }
});

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
