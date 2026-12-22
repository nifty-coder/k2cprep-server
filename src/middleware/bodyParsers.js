const express = require('express');

// True for requests whose body is parsed by the programs, SAT Prep or metrics event router, not by the default (100 kb) parser.
const isProgramPath = (req) => /^\/api\/(programs|sat-prep)(\/|$)/.test(req.path) || /^\/api\/metrics\/event\/?$/i.test(req.path);

// Default JSON parser for every route except those above. Use in place of app.use(express.json()).
const defaultJsonExceptPrograms = () => {
    const parse = express.json();
    return (req, res, next) => (isProgramPath(req) ? next() : parse(req, res, next));
};

module.exports = { isProgramPath, defaultJsonExceptPrograms };
