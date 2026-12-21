const express = require('express');

// Lets the client check that its token belongs to an admin.
const createAdminRouter = ({ requireAdmin }) => {
    const router = express.Router();

    router.get('/admin/session', requireAdmin, (req, res) => {
        res.status(200).json({ status: "success", data: { email: req.adminEmail } });
    });

    return router;
};

module.exports = { createAdminRouter };
