# Claudrinth creator, ratings and moderation update

This update **does not overwrite** `backend.json`, `content.json`, existing uploaded ZIP/JAR files, or current Supabase authentication settings.

## Installation (existing working Claudrinth)

1. Back up your Supabase project and download your current Git repository. Run **only** `backend/migrations/005_creator_reviews_moderation.sql` in **Supabase Dashboard → SQL Editor**. You must already have installed migration `004_project_slugs.sql`.
2. Confirm that the SQL editor reports **Success** with no errors. It adds review records, server-side moderation functions, creator editing, click counters, moderation history and an administrator allowlist.
3. Choose your actual admin user. Sign into Claudrinth with GitHub first. In **Supabase → Authentication → Users**, find the account you want to moderate with and **copy its User UID** (a UUID, **not** your GitHub username).
4. In the Supabase SQL Editor run the following, replacing the placeholder with your *actual* UUID:

   ```sql
   insert into claudrinth_private.admins (user_id)
   values ('PASTE-YOUR-SUPABASE-USER-UUID-HERE'::uuid)
   on conflict (user_id) do nothing;
   ```

   This action must be done from the trusted Supabase SQL Editor, never from `backend.json` or the public website. **Do not publish service-role keys.**
5. Extract `Claudrinth-Community-Update.zip`. Copy its contents over the files in your **existing cloned Git repository**, maintaining the folders and keeping `index.html` and `404.html` at the repo root. Do **not** extract it into a separate Git repository.
6. In Command Prompt, from your Git folder:

   ```cmd
   git add -A
   git commit -m "Add creator editing reviews downloads moderation"
   git push
   ```

7. After GitHub Pages deploys, test your site, `projects.html` and `admin.html`. Sign in to access your creator account or the moderation panel. Refresh with Ctrl+F5 if old JavaScript is cached.

## Features

- **My mods:** Edit the name, summary, description, author display, displayed version, compatible Minecraft versions, loaders, licence, tags, installation instructions, changelog, download message and the creator-declared **Made with AI** disclosure. The existing binary and original version download file are unchanged; uploading another file is still a separate workflow.
- **Reviews:** Read publicly, sign in with GitHub to post a 1–5 star review (15–2,000 characters). One review per account per project; writers can update their existing review. Average rating and review count exclude hidden reviews. Admins can publish their *own* reviews, prominently labelled **Moderator review**; they cannot forge another user's review.
- **Downloads:** Counts clicks on the website's Download button **including unsigned-in visitors**; a one-minute limit avoids accidental repeated clicks in the same session. These are **download clicks, not confirmed successful file transfers**. Direct file URLs and automated external downloads are not measured, and rotating browser sessions can still evade the throttle. Use an Edge Function plus bot protection/controlled download gateway for trustworthy high-volume analytics.
- **Admin panel (`admin.html`):** Available only to UUIDs that you have placed on the Supabase private admin allowlist. Admins may edit mod text, hide or restore mod listings, hide or restore individual reviews, record evidence of an actual security/virus check, clear that badge, and adjust the displayed download count with a reason. Actions are logged in `claudrinth_private.moderation_log`.
- **Virus checked** is a manually attested badge only. The website **does not scan mods for malware**. Admins should check the actual file with an appropriate scanner and enter the scan reference, date and result before awarding the badge. It is *not* a guarantee the file is safe.

## Important limits

- **Takedowns:** Hiding a mod removes the listing and app download access after refresh, **but files in the original PUBLIC Supabase Storage bucket remain accessible through saved direct URLs.** For serious unsafe content, also remove the public object in **Supabase → Storage → claudrinth-mods**. Deleting the file is irreversible, and restoring the listing without re-uploading will leave a broken link. To fully control file access without deletion, migrate to private Storage and serve authorized short-lived download URLs through an audited Edge Function.
- **Count corrections** are explicit logged adjustments, not invented organic clicks. They are marked as corrected in the public stats.
- **Moderation does not automatically detect unsafe files.** Consider a reporting workflow, manual review of new uploads, and content/file scanning before enabling unrestricted public submissions on a larger site.
- Do not deploy a fake `Virus checked` badge or create fabricated user reviews.

## Troubleshooting

If `admin.html` says **Access denied**, ensure you used the account's **Supabase UID**, signed in through GitHub, and inserted that UID in `claudrinth_private.admins`. If the website complains about a missing function, verify migration 005 ran in the **same** Supabase project referenced by your existing `backend.json`, then run `notify pgrst, 'reload schema';`.
