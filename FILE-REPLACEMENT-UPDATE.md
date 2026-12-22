# Claudrinth file replacement — v5.4.1

Mod owners can now replace their uploaded JAR or ZIP from **My mods → Replace mod file**. Administrators can use the same section for any project in **Moderation**.

The new file keeps the existing mod page, short address, owner, reviews and download count. Once the replacement successfully becomes the active download, the database clears the previous **Virus checked** badge and its scan evidence. An administrator must check the new file before applying that badge again.

## Existing v5.4 installations

If migration 007 was already installed, this v5.4.1 upload fix needs only the website files. Skip to step 2; there is no new SQL migration. See JAR-UPLOAD-FIX.md for the selected-file error and recovery.

## 1. Run the database update

Open your existing Supabase project, select **SQL Editor**, and create a new query.

Paste and run the complete contents of the supplied `Claudrinth-File-Replacement.sql`. It is the same SQL as `backend/migrations/007_replace_mod_file.sql` inside the update ZIP. Run either copy once; there is no need to run both.

This migration requires the earlier community/moderation migration **005** and custom-review migration **006**. If those features already work, keep those installed migrations and run **007** only. Do not rerun the initial schema or replace your configuration keys.

**Success. No rows returned** is the expected result. The migration adds the replacement workflow, binds check records to their corresponding files, and refreshes the API schema cache. Existing valid checks keep their original dates until their files change.

## 2. Copy the website update into your Git repository

Extract `Claudrinth-File-Replacement-Update.zip`. Open the extracted folder that directly contains `index.html`, `admin.html` and the `assets` folder.

Click the File Explorer address bar, type `cmd`, then press Enter. This opens Command Prompt in the correct folder even if Windows has added `(1)` or `(2)` to its name.

Run:

```bat
xcopy ".\*" "%USERPROFILE%\Downloads\Claudrinth\" /E /I /Y
cd /d "%USERPROFILE%\Downloads\Claudrinth"
findstr /C:"5.4.1-file-upload-fix" admin.html
git status
```

The copy command should report copied files. The next check should show the new build marker, and Git should list changed files. If the copy reports zero files or Git says the working tree is clean, check that you opened the extracted folder containing the website files before continuing.

Then run:

```bat
git add -A
git commit -m "Add mod file replacement and reset virus checks"
git push
```

Wait for the GitHub Pages deployment to finish in your repository's **Actions** tab. Open [My mods](https://claudrinth.github.io/Claudrinth/projects.html?ui=5.4.1) or [Moderation](https://claudrinth.github.io/Claudrinth/admin.html?ui=5.4.1), and press **Ctrl+F5** to refresh an already-open page.

The patch excludes `backend.json`, your project content, downloads and uploaded media. Your existing service configuration and administrator allowlist remain in use.

## 3. Replace a mod file

1. Sign in and open **My mods**. Administrators can instead open **Moderation**.
2. Find the project and expand **Replace mod file**.
3. Choose the new `.jar` or `.zip` file, up to **25 MiB**.
4. Enter its **New release version**, then select **Upload and replace file**.
5. Wait for the confirmation and check the displayed current filename and version.

The old download remains active during the upload. Publication switches the download to the new file and clears the old check in one database operation. The project stays at the same address. A hidden project stays hidden.

The replacement uses a new storage path. Previous uploaded files are retained in Storage; replacing a download does not revoke old direct file URLs.

## 4. Check the replacement again

In **Moderation**, expand the project's **Virus checked badge** section. Its download link identifies the current file to inspect.

Download and scan that file using your chosen security tools. Enter a reason for the change and the actual **Scan evidence**, then select **Save verified check**. Record useful details such as the scanner, date, file identification and result.

The approval is bound to that exact file path. If someone replaces the file while an administrator has an older page open, the server rejects the stale approval. Reload, download the current file and check it again. Replacing a file in the same admin page also clears the old evidence inputs.

**This update manages manual checks. It does not include an automatic virus scanner.** A replacement is downloadable without the checked badge while awaiting review. The badge records a moderator's check; it does not guarantee that a file is safe.

## Interrupted uploads

Open **Unfinished replacements** in the replacement section. Select **Finish replacement** when the file reached Storage but publication was interrupted. If the final response was lost, this safely confirms whether the server already completed the switch; it does not publish a second copy or clear a newer check.

For an incomplete upload, use **Discard unfinished replacement** and its inline confirmation before selecting the file again. This cleanup removes only that unfinished upload. It preserves the active download and previous releases. Unfinished replacements expire after 24 hours; discard expired entries to free a pending-upload slot.

## Verification and deployment boundary

All **35 isolated PostgreSQL/PGlite checks passed**, covering ownership and administrator permissions, Storage policies, publication, incomplete uploads, cleanup, expiry, stale replacements, check invalidation, retries and preservation of project statistics and reviews. Client filename/archive-header/25 MiB validation, current-file mapping, JavaScript syntax and local asset checks also passed.

Browser verification also passed for owner replacement, updated public release details, preserved counts/reviews, moderator rechecking, a second replacement clearing that check, recovery after a simulated lost response, and the 320-pixel replacement form. The preview uses local mock uploads and a text-only test archive.

These automated checks use an isolated database and representative auth/Storage metadata. They do not exercise live Supabase Storage HTTP calls or perform malware scans. Preparing this update did not change your live Supabase project or deploy to GitHub; complete the installation steps above to enable it on your site.
