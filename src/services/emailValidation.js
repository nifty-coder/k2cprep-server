// Email reputation check through the Abstract API. Fails open: any problem counts as valid.
const axios = require('axios');
const { getAbstractApiKey } = require('../config/env');

// Resolves to { valid: true } or { valid: false, message }.
const validateEmail = async (email) => {
    const apiKey = getAbstractApiKey();

    if (!apiKey) {
        console.error("ABSTRACT_API_KEY is missing in server environment");
        return { valid: true };
    }

    try {
        const response = await axios.get(`https://emailreputation.abstractapi.com/v1/?api_key=${apiKey}&email=${email}`, {
            timeout: 10000 // 10 second timeout
        });
        const data = response.data;

        if (data.email_deliverability?.status === "undeliverable") {
            return { valid: false, message: "This email domain does not exist or cannot receive emails." };
        } else if (data.email_quality?.is_disposable === true) {
            return { valid: false, message: "Please use a permanent email address (no disposable emails)." };
        }
        return { valid: true };
    } catch (error) {
        console.error("Email validation API error (timeout or failure):", error.message);
        // If timeout or any other error occurs, assume email is valid to avoid blocking the user
        return { valid: true };
    }
};

module.exports = { validateEmail };
