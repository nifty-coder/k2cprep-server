# K2C Prep server

Express API behind the K2C Prep website: contact form, programs, SAT Prep, testimonials and metrics, stored in Firebase Realtime Database.

## Layout

```
index.js          shim for `node index.js`; loads src/server.js
src/
  server.js       loads .env and starts listening
  app.js          builds the Express app (CORS, body parsing, routers)
  config/         environment settings, CORS origins, Firebase setup
  middleware/     admin auth, body parsing, body errors, rate limiting
  routes/         one router per area
  services/       email, email validation, program reads, metrics
  validation/     request and record validators
  data/           seed data
  lib/            database helpers and paths
scripts/          seeding and migration commands
test/             tests (*.test.js) and helpers/
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Start the server |
| `npm run dev` | Start with nodemon |
| `npm test` | Run the tests |
| `npm run seed:programs` | Seed `/programs` when empty (`-- --dry-run` to preview) |
| `npm run seed:sat` | Seed the SAT Prep record when absent (`-- --dry-run` to preview) |
| `npm run migrate:sat` | Move `/satPrep` to `/programs/sat-prep` (`-- --dry-run` to preview) |
| `npm run update:sat-addons` | Replace the SAT Prep add-ons and their heading with the seed's (`-- --dry-run` to preview) |

Settings are read from `.env`; `.env.example` lists the names.
