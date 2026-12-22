# File replacement verification — v5.4.1

## v5.4.1 selected-file regression

All 22 focused Node checks passed in `qa/test-replacement-file-read.mjs`. They cover one source read, no disk-backed source slicing, exact snapshot bytes and MIME, original filename preservation, source mutation/removal after preparation, initial read errors, byte-length mismatch, size and header validation, and distinguishing local file errors from Storage errors.

The real browser preview exercised a controlled NotFoundError at the production file-read boundary. The new recovery text appeared, the chosen file was cleared, the entered version remained 2.1.1, and reservation/upload/publish counters stayed at zero. The original file and check stayed unchanged.

Next, a 385-byte text-only JAR fixture was selected through the browser's actual file chooser. The production uploader read it from disk and passed the independent snapshot to a mock Storage service that consumed all bytes. Exactly one reservation, upload and publication completed. The current filename/version updated and the old check badge cleared. The same project statistics and reviews remained.

The preview service passed 12 additional fixture checks. Syntax, local asset validation, and the full 5.4.1 module cache chain passed. All SQL files are byte-identical to the v5.4 version tested below; no new migration is required.

These checks do not reproduce the user's Windows filesystem, prove why their source file became unavailable, or upload to live Supabase. A file that cannot be read initially must still be selected again from an available local copy.

## Database (unchanged from v5.4.0)

The real base SQL plus migrations 005, 006 and 007 ran in an isolated PostgreSQL/PGlite database. All 35 checks passed. Coverage includes owner, administrator, other-member and anonymous permissions; current permission changes; pending-object Storage policies; file size and MIME metadata; incomplete uploads; 24-hour expiry; five pending-intent quota; safe cleanup; hidden listings; stale competing replacements; manual check binding; idempotent retries after fresh checks and later releases; and preserving URLs, reviews and recorded downloads.

Run from the updated repository root with PGlite available:

```bash
node qa/test-file-replacement.mjs
```

An existing installation can instead be selected with the PGLITE_MODULE environment variable pointing to its dist/index.js. No live credentials are used.

## Client and public mapping

Passed JavaScript syntax checks and local asset/content validation. Focused validation covered JAR/ZIP filenames, archive headers, MIME normalization, empty files, the exact 25 MiB boundary, oversize files and service/permission error messages. Public mapping checks covered legacy records, matching/mismatched file-check bindings, cleared checks, the replacement date and new download path.

## Browser preview

The preview copied production UI files and substituted an isolated local service. A synthetic JAR contained only text metadata and a README; no executable mod or malware scanner was run.

- My mods replaced the original file and changed the release from 2.0.6 to 2.1.0.
- The public page showed the new filename, size and version. The old check badge disappeared. The project address, 17,823 fixture download clicks, two account reviews and 3.5/5 fixture rating remained.
- Moderation linked to the exact new file and accepted a simulated check record for it.
- A second replacement to 2.2.0 intentionally lost its final server response. Finish replacement recovered the committed result without uploading a second file.
- The second replacement cleared the recheck badge and old evidence inputs, and updated the file-to-check link.
- The replacement section remained readable within a 320-pixel preview.

The preview service separately passed 23 bounded fixture checks. Preview controls, sample archives, local mock state and test accounts are excluded from the release package.

## Boundaries

No live Supabase writes, real Storage HTTP upload, OAuth login, GitHub deployment, automatic virus scan or multi-connection race test was performed. The database harness uses representative auth and Storage schemas. Normal website downloads remain available while a replacement awaits a manual check; this feature removes an outdated approval rather than quarantining files.
