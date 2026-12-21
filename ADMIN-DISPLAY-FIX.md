# Claudrinth — Clean stats & moderation controls (5.1)

This is an **incremental front-end fix** for Claudrinth Community & Moderation Update 5.0. It does not contain `backend.json`, `content.json`, download files or uploaded media.

## Changes

- Project hero: download clicks and rating/review total show as small icons and text. No background boxes, pill borders or bulky padding.
- Made with AI: code symbol plus creator-declared label, without a pill.
- Virus checked: check symbol plus text, without a pill. Only moderators can mark a completed check, which **does not guarantee a mod is safe**.
- Admin panel: replace browser pop-ups with clear inline forms and messages. Required reasons must have 8–500 characters; scan evidence must have 12–500 characters.
- Admin can enter a **corrected displayed download total** (not a +/− increment). The change is converted to an audited correction. Maximum adjustment per action is 100,000 clicks. This is for documented corrections, not invented popularity.
- After saving, admin badge status and public counts are fetched again and the moderation history refreshes. If the database rejects an action, its exact error appears beside the form.

## Install

1. Unzip `Claudrinth-Clean-Stats-Admin-Fix.zip` into `Downloads\\Claudrinth-Clean-Stats-Admin-Fix`.
2. In Command Prompt, with your GitHub repository already at `Downloads\\Claudrinth`:

   ```cmd
   xcopy "%USERPROFILE%\\Downloads\\Claudrinth-Clean-Stats-Admin-Fix\\*" "%USERPROFILE%\\Downloads\\Claudrinth\\" /E /I /Y
   cd /d "%USERPROFILE%\\Downloads\\Claudrinth"
   git add -A
   git commit -m "Clean up mod stats and repair moderation controls"
   git push
   ```
3. Wait for GitHub Pages deployment, then refresh with Ctrl+F5. Open **Moderation**, expand the **Virus checked badge** or **Set displayed download clicks** section for a mod, complete the form and click Save.
4. Refresh that mod's **public project page** to see the updated badge/count.

## Database prerequisites

**This update doesn't require new SQL** if the previous `005_creator_reviews_moderation.sql` migration succeeded and your GitHub-login Supabase account was added to the admin allowlist. If actions still show a database error, the page now displays it. For checking the migration, run this *read-only* query in Supabase SQL Editor:

```sql
select to_regprocedure('public.moderate_claudrinth_project(uuid,text,text,text)') as moderation_function;
```

If the result is `null`, run your previous migration file `backend/migrations/005_creator_reviews_moderation.sql` in Supabase SQL Editor, and then:

```sql
notify pgrst, 'reload schema';
```

Don't rerun the entire initial `schema.sql`. If you see a different error, copy its exact text from the admin panel.

## Measurement and trust notes

Counts are **download button clicks**, including guests, not guaranteed completed downloads. The site limits repeat clicks with a client token but does not prevent all artificial traffic. Admin corrections are logged and the public project displays a small 'Adjusted count' note when nonzero.

The scan badge is manual and only appears after a moderator records evidence. A security check is not a guarantee of safety. Hiding a listing doesn't revoke a public Supabase file URL; remove unsafe files in Supabase Storage too.

## Validation

JavaScript syntax checks, static community UI tests, and prior privacy / routing / Github Pages bridge tests passed locally. A live Supabase admin RPC and the live GitHub Pages deploy have **not** been exercised here.
