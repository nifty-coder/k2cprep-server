const express = require('express');
const { hasRequiredContactFields } = require('../services/contactEmail');
const { createTransporter, sendContactEmails } = require('../services/mailer');
const { validateEmail } = require('../services/emailValidation');

// recordEvent(type) counts the outcome in the metrics; it never rejects.
const createContactRouter = ({ recordEvent }) => {
    const router = express.Router();

    router.post('/contact', async (req, res) => {
        if (!hasRequiredContactFields(req.body)) {
            return res.status(400).json({ status: "error", message: "Missing required fields" });
        }

        const transporter = await createTransporter();

        if (!transporter) {
            recordEvent('contact_failed');
            return res.status(500).json({ status: "error", message: "Failed to create email transporter" });
        }

        try {
            await sendContactEmails(transporter, req.body);
            res.status(200).json({ status: "success", message: "Email sent successfully" });
            recordEvent('contact_sent');
        } catch (error) {
            console.error("Error sending email:", error);
            res.status(500).json({ status: "error", message: "Failed to send email" });
            recordEvent('contact_failed');
        }
    });

    router.post('/validate-email', async (req, res) => {
        const { email } = req.body;
        res.json(await validateEmail(email));
    });

    return router;
};

module.exports = { createContactRouter };
