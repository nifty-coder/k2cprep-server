// Environment settings for the web app. Each is read when called, so .env is loaded first
// and tests can change values. Firebase settings are read in ./firebase.js.
const DEFAULT_PORT = 5001;
const DEFAULT_RECEIVER = 'info@k2cprep.com';

const getPort = () => process.env.PORT || DEFAULT_PORT;

const getSmtpCredentials = () => ({ user: process.env.SMTP_USER, pass: process.env.SMTP_PASS });

const getSenderAddress = () => process.env.EMAIL_USER;

const getReceiverAddress = () => process.env.RECEIVER_EMAIL || DEFAULT_RECEIVER;

const getAbstractApiKey = () => process.env.ABSTRACT_API_KEY;

const getAdminEmails = () => (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

module.exports = {
    getPort, getSmtpCredentials, getSenderAddress, getReceiverAddress, getAbstractApiKey, getAdminEmails
};
