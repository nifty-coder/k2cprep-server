// Entry point: loads .env, then starts listening.
require('dotenv').config();
const { createApp } = require('./app');
const { getPort } = require('./config/env');

const PORT = getPort();

createApp().listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
