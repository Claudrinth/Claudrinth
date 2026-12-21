# Claudrinth custom reviews — v5.3.0

Administrators can create several reviews for a mod using a custom public display name, a 1–5 star rating and review text. The public review shows **Admin-created** beside the chosen name.

Custom reviews count toward the total number of reviews. The community average rating uses account reviews only. An optional moderation note is stored in private administrator history and is not shown on the public review.

## 1. Apply the database update

In your **existing Supabase project**, open **SQL Editor** and run the entire contents of either:

- `Claudrinth-Custom-Reviews.sql`, supplied separately; or
- `backend/migrations/006_admin_custom_reviews.sql` inside the ZIP.

These files contain the same migration; run only one of them. The existing community migration **005 must already be installed**. A successful result of **“Success. No rows returned”** is expected.

This migration preserves existing reviews and projects. It can be run again safely and requests a schema-cache refresh. You do not need to rerun the full `schema.sql`, create another Supabase project or change your configuration keys.

## 2. Copy the website update into your Git repository

Extract `Claudrinth-Custom-Reviews-Update.zip` into:

```text
C:\Users\PartyFest Business\Downloads\Claudrinth-Custom-Reviews-Update
```

Check that `index.html`, `admin.html` and `assets` are directly inside the extracted folder. Then open **Command Prompt** and run:

```bat
cd /d "%USERPROFILE%\Downloads\Claudrinth"
xcopy "%USERPROFILE%\Downloads\Claudrinth-Custom-Reviews-Update\*" "%USERPROFILE%\Downloads\Claudrinth\" /E /I /Y
findstr /C:"5.3.0-custom-reviews" index.html
git status
```

The `findstr` command should print the new build-marker line. `git status` should show changed files. Git commands belong in your existing `Claudrinth` repository, not the extracted update folder.

Commit and publish the copied files:

```bat
git add -A
git commit -m "Add admin custom reviews"
git push
```

Wait for the GitHub Pages deployment to finish successfully in the repository's **Actions** tab, then open:

<https://claudrinth.github.io/Claudrinth/admin.html?ui=5.3.0>

If an already-open tab shows the old panel, use **Ctrl+F5** after deployment finishes.

## 3. Create and manage reviews

Sign in with your existing administrator account, find the mod and expand **Manage reviews**.

1. Enter the **Display name**, **Star rating** and **Review text**.
2. Add a private **Moderation note** if useful.
3. Select **Publish custom review**.
4. Use **Create another review** to start a separate entry.

Names allow 1–60 characters; review text allows 15–2,000. Each custom entry can be edited, hidden or restored in the review list. Editing a hidden review keeps it hidden until you restore it. Regular account reviews retain their account identity and existing moderation controls.

## Included and preserved

This is an update for the existing community site. It includes the new review interface and database migration, together with the previous clean metadata layout and admin fixes. It does not contain or replace `backend.json`, `content.json`, your download files or uploaded media. Your current Supabase credentials and administrator allowlist remain in use.

## Verification

**28 database checks passed** using the actual schema and migration in isolated PostgreSQL through PGlite. Checks covered administrator permissions, public read restrictions, blocked direct writes, custom creation/editing/hiding/restoring, account-review preservation, validation limits, audit records, repeated migration application, review totals, community averages and unchanged download counting.

Browser checks passed in an isolated local preview: creating two custom reviews on the same project, editing a saved name/rating/text, hiding a review, refreshing totals, displaying the public review label and rendering HTML-like input as plain text. The community average stayed unchanged when custom reviews were added. The form was also visually checked at a 320-pixel width, with its fields and buttons fitting the layout. The preview used a simulated administrator and local test records; it did not write to your live database.

No live Supabase migration or GitHub deployment has been performed by the assistant; the installation steps above apply the update to your site.
