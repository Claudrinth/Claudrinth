# Claudrinth custom reviews — v5.3.1

This fixes the admin review workflow. Each project has an **Add custom review** action that opens a dedicated creation form. Enter a display name, a 1–5 star rating and a public review/reason, then select **Publish new review**. After a successful save, the fields clear and the form stays ready for the next separate entry.

**Manage existing reviews** has its own editor for changing a selected custom review. Editing there does not switch or overwrite the new-review form. The old shortcut to your personal account review has been removed from the admin actions.

Administrators also see **Add custom reviews** on a project's public Reviews tab. That shortcut opens the correct project's creation form in Moderation. The ordinary public form is now explicitly headed **Your account review**.

Custom entries show an **Admin-created** label and count toward the review total. The community average rating still uses account reviews. The optional moderation note is private; **Review / reason** is the public text.

## 1. Database update — only if you have not already installed it

If you successfully ran the previous custom-review SQL (migration **006**), skip this step. There is no new database change in v5.3.1.

Otherwise, in your existing Supabase project's **SQL Editor**, run the complete contents of `backend/migrations/006_admin_custom_reviews.sql` from this ZIP. It is identical to the previously supplied `Claudrinth-Custom-Reviews.sql` and requires the existing community migration **005**.

**Success. No rows returned** is the expected result. Existing projects and reviews are preserved. Do not rerun the initial schema or change your configuration keys.

## 2. Apply the website files

Extract this updated ZIP into a folder. Open the extracted folder that directly contains `index.html`, `admin.html` and `assets`.

Click the File Explorer address bar, type `cmd`, then press Enter. This opens Command Prompt in the correct extracted folder even if Windows added `(1)` or `(2)` to its name.

Run:

```bat
xcopy ".\*" "%USERPROFILE%\Downloads\Claudrinth\" /E /I /Y
cd /d "%USERPROFILE%\Downloads\Claudrinth"
findstr /C:"5.3.1-custom-reviews" admin.html
git status
```

The copy command should report copied files, `findstr` should show the new build marker, and Git should list changed files. If it does not, check the extracted folder before continuing.

Then run:

```bat
git add -A
git commit -m "Separate custom review creation from editing"
git push
```

Wait for GitHub Pages to finish deploying in the repository's **Actions** tab. Then open:

<https://claudrinth.github.io/Claudrinth/admin.html?ui=5.3.1>

Press **Ctrl+F5** if an already-open tab shows the old interface.

## 3. Add multiple separate reviews

1. Sign in with your existing administrator account and find the mod in **Moderation**.
2. Click **Add custom review**.
3. Enter the **Display name**, **Star rating** and **Review / reason**.
4. Click **Publish new review** in the form.
5. Enter the next name, rating and reason in the cleared form and submit again.

Every successful submission creates another review. No extra New/Reset button is required. Use **Manage existing reviews → Edit custom review** only when you want to change a particular saved entry. Hide and Restore remain available there too.

Names allow 1–60 characters and review text allows 15–2,000. Failed saves keep your text. While a save is in progress, the form prevents another submission. The existing account-review identity and limits remain unchanged.

## Included and preserved

This patch includes the custom-review frontend, the unchanged migration 006 and its database checks, plus the previous clean metadata layout and admin fixes. It does not include your backend configuration, project content, downloads or uploaded media. Your existing Supabase configuration and admin allowlist stay in use.

## Verification

Migration 006 is unchanged from v5.3.0, where all **28 isolated database checks passed**, covering permissions, independent custom entries, edit/hide/restore, validation, audit history, account-review preservation, totals and unchanged download counting.

Browser verification passed in an isolated preview with a simulated administrator who already had an account review. The public Add custom reviews shortcut opened the matching creation form. Two consecutive submissions created separate entries without using a New or Reset control. Editing the first saved review preserved a third draft in the creation form; publishing that draft added a third separate entry. All three custom entries appeared publicly alongside the two unchanged account reviews, with the community average still 3.5/5. The creation form was also checked visually at 320 pixels wide.

The preview used local test records only. No live Supabase changes or GitHub deployment were performed during preparation.
