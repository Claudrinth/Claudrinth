# Claudrinth v4 verification

## Automated checks

- 32 existing backend, row-level-security and storage-policy checks passed against the full updated schema in an ephemeral PostgreSQL-compatible PGlite database.
- 26 migration and project-address checks passed, including upgrading existing published records, ownership, duplicates, retained aliases, draft privacy, immutable release files, and repeat application of the migration/full schema.
- 29 route checks and 10 GitHub Pages redirect/bootstrap checks passed. The latter execute the shipped 404.html script and boot.js in Node VM and check root/repository paths, tabs, aliases, rejected malformed paths and a fixed asset base.
- 12 browser-storage preference checks passed, including prior acceptance/refusal, expiry, unavailable storage and preservation of authentication keys.
- Application JavaScript syntax and the packaged file/content validator passed.

The database tests use isolated local fixtures, not a live Supabase service. PostgreSQL unique constraints enforce competing address reservations; the single-connection test suite does not simulate simultaneous network requests.

## Browser checks

The managed preview showed the category homepage and the existing public community project without the demo entry. An old starter-project hash returned to the homepage. The light-mode sidebar card was readable. Cookie settings reopened from the footer; an isolated fresh visitor received the banner, and accepting then reloading retained the choice.

The new My mods controls were exercised with an isolated mock backend: an occupied address showed an error, and a confirmed change updated the displayed project link. No real project, account, storage file or database setting was changed during these checks.

The preview server did not complete a direct /project/... navigation; the browser reached its internal error page. Direct-path redirect behavior was verified with the shipped-script tests, not a successful browser refresh on the deployed GitHub site. Publish the supplied root-level 404.html and perform the direct-link/open/refresh checks in LINKS-UPDATE.md after deploying. OAuth, real uploads and the new address RPCs still need their normal live deployment check after applying the SQL migration.
