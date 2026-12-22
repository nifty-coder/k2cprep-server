// Sends the two contact-form emails through SMTP2GO.
const nodemailer = require('nodemailer');
const { getSmtpCredentials, getSenderAddress, getReceiverAddress } = require('../config/env');
const { buildNotification, buildConfirmationText } = require('./contactEmail');

// Returns null when the transporter cannot be created.
const createTransporter = async () => {
    try {
        const { user, pass } = getSmtpCredentials();
        if (!user || !pass) {
            console.error("Missing SMTP_USER or SMTP_PASS in environment variables");
            return null;
        }

        return nodemailer.createTransport({
            host: "mail.smtp2go.com",
            port: 2525, // Standard SMTP port, often works better on cloud platforms than 465
            secure: false, // true for 465, false for other ports
            auth: { user, pass },
            connectionTimeout: 10000,
            greetingTimeout: 10000
        });
    } catch (error) {
        console.log("Error creating transporter:", error);
        return null;
    }
};

// Sends the notification to K2C, then the confirmation to the user. Rejects if either fails.
const sendContactEmails = async (transporter, { name, email, phone, program, message, subcategory }) => {
    const notification = buildNotification({ name, email, phone, program, message, subcategory });
    const notificationMailOptions = {
        from: getSenderAddress(),
        to: getReceiverAddress(),
        subject: notification.subject,
        text: notification.text,
        html: notification.html,
        replyTo: email
    };

    const confirmationMailOptions = {
        from: getSenderAddress(),
        to: email,
        subject: 'Thank you for contacting K2C Prep!',
        text: buildConfirmationText({ name, program, subcategory }),
        replyTo: getReceiverAddress()
    };

    await transporter.sendMail(notificationMailOptions);
    await transporter.sendMail(confirmationMailOptions);
};

module.exports = { createTransporter, sendContactEmails };
