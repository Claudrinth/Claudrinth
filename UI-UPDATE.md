# Claudrinth update instructions

The current package is **Claudrinth-Links-Fix-Update.zip**. Follow **[LINKS-UPDATE.md](LINKS-UPDATE.md)** for the complete Windows and GitHub upload steps.

This release fixes the category homepage, hides demo-only projects, corrects the light-mode community card and independently loads the cookie controls. It also adds clean community project links such as `/Claudrinth/project/fabric-api` and an owner-only **My mods** page for editing available 3–40-character addresses.

## What to apply

1. Run `backend/migrations/004_project_slugs.sql` once in the SQL Editor of your existing Supabase project. **Success. No rows returned** is expected.
2. Copy the extracted update contents into your real cloned Git repository, preserving the folder structure. Include root-level `404.html`.
3. Commit, push, wait for Pages to deploy, and check the homepage, clean links, cookies and an existing download.

Keep your working `backend.json`, `content.json`, downloads, vendor libraries and images; the update ZIP excludes them. Your GitHub sign-in provider and storage setup remain in place. Run Git commands in the existing clone—normally `%USERPROFILE%\Downloads\Claudrinth`—rather than the extracted ZIP folder.

The earlier interface-only update did not need a database change. This release adds unique editable addresses, so it needs the supplied small migration. Use the current instructions in [LINKS-UPDATE.md](LINKS-UPDATE.md).

Cookie choices already stored by visitors remain respected. Use **Cookie settings** in the footer to reopen them, or a private window to test the first-visit prompt. Existing real-project links continue to work; old demo-only links return to the category homepage.
