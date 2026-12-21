# Connect Claudrinth’s public mod uploads

The website stays on GitHub Pages. Supabase stores the uploaded files, public mod listings and uploader accounts. Visitors use **Sign in with GitHub**, then upload a mod from **Add a Mod**. They do not receive access to your website repository.

This backend has to be connected once. Until then, the Add a Mod page explains that uploads are not connected; it does not claim to have saved files.

## Updating an already working site

For the clean project links and **My mods** address editor, run the entire `backend/migrations/004_project_slugs.sql` file in the SQL Editor of your **existing** Supabase project. **Success. No rows returned** is the expected result. The migration preserves projects, owners, files and sign-in settings; it assigns addresses to existing mods and keeps earlier addresses as aliases when an owner changes one.

Keep your working `backend.json`, GitHub provider and buckets. You do not need to repeat the fresh-install steps below. Follow [LINKS-UPDATE.md](../LINKS-UPDATE.md) for the website update and checks.

For a **fresh installation**, `backend/schema.sql` already includes the v4 address support. Run that full schema once; there is no need to apply the separate migration afterward.

## 1. Create the Supabase project

1. Sign in at [Supabase](https://supabase.com/dashboard) and create a project in a **Free** organization.
2. Give it a name such as `Claudrinth`, choose a region, and keep the database password in your password manager.
3. Wait for the project to finish starting.

As checked on 21 December 2026, the Free plan includes **1 GB file storage**, **500 MB database storage**, **5 GB egress** plus **5 GB cached egress**, and **50,000 monthly active users**. Free projects can pause after a week of inactivity. These are the backend provider’s limits, not unlimited hosting; watch the Usage page as downloads grow. Check [current Supabase pricing](https://supabase.com/pricing) before choosing or changing a plan.

## 2. Install the database and storage rules

1. Open your Supabase project’s **SQL Editor**.
2. Create a new query.
3. Open the supplied `backend/schema.sql` file, copy its entire contents into the query, and run it.
4. Check that the query completes successfully.

It creates the `claudrinth_projects` table, the `claudrinth-mods` and `claudrinth-icons` buckets, and the rules used by the uploader. It also installs the unique address registry, existing-link resolution and owner-only address editing functions. Do not disable Row Level Security or add a broad public write policy. The included rules already allow signed-in uploaders to submit their own files.

The script is for a fresh Claudrinth backend. Rerunning it reapplies its own policies, functions and bucket limits while preserving submitted projects and stored files.

## 3. Connect GitHub sign-in

In Supabase, open **Authentication → Sign In / Providers → GitHub**. Copy the **Callback URL** shown there.

In your GitHub account, open **Settings → Developer settings → OAuth Apps → New OAuth App** and enter:

| GitHub field | Value |
| --- | --- |
| Application name | Claudrinth |
| Homepage URL | `https://claudrinth.github.io/Claudrinth/` |
| Authorization callback URL | The Supabase Callback URL you just copied, ending in `/auth/v1/callback` |

Register the application. Copy its **Client ID** and generate a **Client secret**. Put both into the Supabase GitHub provider settings, enable the provider, and save. Keep the client secret inside Supabase; it does not belong in GitHub files or in the public website configuration.

These are the provider’s [official GitHub sign-in instructions](https://supabase.com/docs/guides/auth/social-sign-in/auth-github). This version uses GitHub sign-in, so you do not need an email password form or a mail service for account confirmation.

## 4. Set the website return address

In Supabase **Authentication → URL Configuration**, enter:

| Setting | Exact value |
| --- | --- |
| Site URL | `https://claudrinth.github.io/Claudrinth/` |
| Redirect URL to add | `https://claudrinth.github.io/Claudrinth/add-mod.html` |

Keep the capital **C** in `Claudrinth`. If you later rename the repository or use a custom domain, update these URLs. Supabase only returns users to an allowed redirect URL; see its [redirect URL documentation](https://supabase.com/docs/guides/auth/redirect-urls).

Allow new users to sign up in the project’s authentication settings. Leave anonymous sign-in disabled. The supplied site starts GitHub sign-in and uses the returned authenticated account for uploads.

## 5. Connect the website to Supabase

Find the project URL and **publishable key** in Supabase’s **Connect** dialog or project API settings. The key normally starts with `sb_publishable_`.

Edit `backend.json` at the root of your GitHub repository:

```json
{
  "supabaseUrl": "https://YOUR-PROJECT-REFERENCE.supabase.co",
  "publishableKey": "sb_publishable_YOUR-REAL-PUBLISHABLE-KEY"
}
```

Replace both example values with the actual values, keep the quotation marks, and commit the file. The publishable key is designed to be in a browser application; the database and storage policies enforce what each user can access. Never put a secret key, service-role key, database password or GitHub OAuth client secret here. See [Supabase’s API key guidance](https://supabase.com/docs/guides/getting-started/api-keys).

After GitHub Pages deploys the commit, refresh your site.

## 6. Test one real upload

1. Open `https://claudrinth.github.io/Claudrinth/add-mod.html`.
2. Choose **Sign in with GitHub**, complete GitHub’s sign-in/consent screen, and return to Claudrinth.
3. Fill in the mod’s details, choose an available project address, and select its `.jar` or `.zip` file. An icon is optional.
4. Choose **Upload mod** and keep the page open until it confirms publication.
5. Open the resulting project page and test its download.
6. Check the project from another browser or a private window to confirm public discovery and downloads. Paste its `/project/…` link into a new tab and refresh it.
7. Open **My mods** while signed in as the uploader. Confirm that changing its address updates the share link and the previous address still opens the same project. Only the uploading account may edit its address.

The file must be uploaded successfully before its listing can be published. A real backend connection and this live test are necessary to verify your deployment; the template package alone cannot prove that your Supabase configuration is complete.

## Limits and operation

| Item | This template’s limit |
| --- | --- |
| Mod file | `.jar` or `.zip`, up to 25 MiB |
| Optional icon | PNG, JPEG or WebP, up to 2 MiB |
| Project address | 3–40 lowercase letters, numbers and single hyphens between words; unique across current and retained addresses |
| Unfinished uploads | Up to 5 per account |
| New published mods | Up to 30 per account per rolling 24 hours |

The mod and icon buckets are public because submitted mods are intended for public download. A file URL can be accessed once that file has been uploaded, even if its listing has not yet finished publishing. Only complete published listings appear in the public catalog.

Uploaded release files are immutable through the website. Users can submit mods and edit the public addresses of their own projects through **My mods**. They cannot change another user’s address, replace another user’s file, or change the whole site. Changing an address leaves the project ID, ownership and files intact; the previous address remains reserved for the same project. Site owners still edit branding and static content in GitHub.

The uploader sends original file bytes. It does not decompile, rewrite, or execute mods. File extension/MIME checks and archive markers are format checks, not a malware scan. Supabase’s [Storage access controls](https://supabase.com/docs/guides/storage/security/access-control) enforce the server permissions.

### Unfinished uploads

Database changes and file storage cannot form one combined transaction. A failed upload can leave an unpublished draft; the application attempts to clean up failed submissions. If a browser closes unexpectedly, a draft can remain for later cleanup.

To remove a draft as the administrator, find it in `claudrinth_projects`, note its `file_path` and optional `icon_path`, remove the corresponding objects using Supabase’s **Storage** interface, then remove the draft row. Do not delete rows directly from `storage.objects`: that is storage metadata, not the file-deletion interface. Published mods are managed separately by the site administrator.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| Uploads are not connected | Both values in `backend.json` must be filled with actual values and committed to GitHub. |
| GitHub sign-in is unavailable | Enable the GitHub provider and check its Client ID and Client secret. |
| Login returns to the wrong page | Check the two Supabase URL Configuration values and the GitHub OAuth Callback URL. They serve different purposes. |
| Permission denied or a missing RPC/table error | For a new installation, run the entire schema in the Supabase project referenced by `backend.json`. For an existing working site missing the new slug functions or column, run the full `backend/migrations/004_project_slugs.sql` there. |
| Address is unavailable | Use 3–40 lowercase letters, numbers and single hyphens between words. Current and older reserved addresses of another project cannot be claimed. |
| Clean link stays on GitHub’s generic 404 | Publish the supplied `404.html` beside `index.html` and wait for the Pages deployment. The database migration alone cannot add the website’s redirect bridge. |
| Storage reports access denied | Confirm you are signed in and using the provided page; each upload needs its own reserved draft and returned path. |
| File too large | Mod files must be no larger than 25 MiB and icons no larger than 2 MiB. The project’s global Storage limit must also allow those sizes. |
| Five unfinished uploads | Finish or clean up previous drafts before starting another. |
| Upload interruption | Reopen the page and use its available retry/cleanup action; do not assume the mod was published until the page confirms it. |
| Previously working backend is unavailable | Check the Supabase project status and Usage page, including whether a Free project has paused. |

## Developer API contract

- `begin_claudrinth_upload(p_submission jsonb)` validates and stores bounded metadata as a draft, reserves its address, and returns `id`, `slug`, `owner_id`, `file_path`, `icon_path`, and `status`. An omitted or blank optional `slug` generates an available address from the mod name, so earlier upload clients remain compatible.
- Upload the file to bucket `claudrinth-mods` and the optional icon to `claudrinth-icons` using the exact returned paths and the signed-in user’s session, with overwrite disabled.
- `publish_claudrinth_upload(p_project_id uuid)` verifies the stored objects belong to that uploader and match the expected size and MIME type, then returns the full published row. Repeating it for the same published mod is safe and returns that row without changing it.
- `cancel_claudrinth_upload(p_project_id uuid)` removes only the caller’s draft, and only after its files have been removed through the Storage API. It cannot remove a published listing. Cancelling a draft releases its reserved addresses.
- `claudrinth_slug_available(p_slug text, p_project_id uuid default null)` checks format and availability for a signed-in user. When a project ID is supplied, the caller must own it; its own retained address is available to that project. An availability check does not reserve a name.
- `set_claudrinth_project_slug(p_project_id uuid, p_slug text)` changes only the caller’s project address, atomically enforcing uniqueness and retaining older addresses. It returns the updated project row.
- `resolve_claudrinth_project_slug(p_slug text)` returns the published project for a current or retained address, or `null`. Public resolution never exposes an unpublished draft.

Required submission fields: `name`, `summary`, `description`, `author`, `version`, `minecraft_versions` (text array), `loaders` (text array), `environment`, `license`, `file_name`, `file_size` (bytes), and `file_mime`.

Optional fields: `slug`, `tags`, `install`, `changelog` (text arrays), `download_message`, and the complete optional icon trio `icon_name`, `icon_size`, `icon_mime`. Omit the icon trio when there is no icon.

The table stores the fields above plus the current slug, server IDs, status, timestamps and storage paths. A private registry reserves current and earlier slugs for each project; its writes go through the provided functions and trigger. Query `status = 'published'` for the public catalog. The site converts each published row to its normal project format. Server RPCs check ownership; anonymous visitors can read published listings but cannot reserve or publish uploads.
