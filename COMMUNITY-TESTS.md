# Technical checks and constraints

- JavaScript module syntax check: `node --check assets/*.js` individually.
- Existing route and GitHub Pages bridge tests: `node qa/test-routes.mjs` and `node qa/test-pages-bridge.mjs`.
- Existing privacy-storage tests: `node qa/test-privacy.mjs`.
- Migration SQL must be tested in the user's Supabase SQL Editor; this package does not connect to or alter the user's Supabase database automatically.
- Real-world review submissions, guest counts, admin authorization, and public-file removal cannot be verified until after migration and deployment. Check them on the published site with an ordinary and an admin account.
