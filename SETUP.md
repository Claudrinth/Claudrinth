# Set up and update Claudrinth

Your website address is **<https://claudrinth.github.io/Claudrinth/>**. The repository is `claudrinth/Claudrinth`; preserve the capital **C** in its path.

This update fixes the category homepage, light-mode readability and cookie entry point, and adds editable clean addresses for community mods. **For an existing working site, run the supplied address migration and keep your existing backend configuration, GitHub sign-in provider and storage setup.**

For the exact Windows update steps, use [LINKS-UPDATE.md](LINKS-UPDATE.md). The later backend setup sections in this guide are for new installations.

## 1. Update the site you already uploaded

1. Extract **Claudrinth-Links-Fix-Update.zip**.
2. In your existing Supabase project’s **SQL Editor**, run the entire `backend/migrations/004_project_slugs.sql` file. **Success. No rows returned** is the expected result. This adds project addresses while preserving existing uploads and owners.
3. Open your actual local Git clone—the folder containing the existing website and hidden `.git` directory. In Windows Command Prompt, this is normally:

```cmd
cd /d "%USERPROFILE%\Downloads\Claudrinth"
git status
```

4. When the working tree is clean, run `git pull --ff-only` before copying the update, to bring in edits made directly on GitHub. Keep and resolve any uncommitted changes first.
5. Copy the extracted files and folders into the clone, keeping the directory structure. `index.html` and **`404.html`** must be directly at the publishing root.
6. Keep your working `backend.json`, `content.json`, downloads, vendor libraries and images. The update ZIP excludes those files; it includes the small SQL migration above.
7. Review, commit and push:

```cmd
git add -A
git commit -m "Fix homepage, cookies and editable project links"
git push
```

Wait for Pages to deploy the latest commit, then open the root site and press **Ctrl + F5**. The extracted ZIP folder is not a Git repository; running Git there causes the “not a git repository” error. See [LINKS-UPDATE.md](LINKS-UPDATE.md) for the `xcopy` command and verification checklist.

Alternatively, use GitHub’s **Add file → Upload files** screen to upload the extracted contents, including nested `assets/` and `backend/` files and root-level `404.html`. Commit to the publishing branch. Keep the retired `editor.html` and `assets/editor.js` stubs included in the update so old public editor entry points remain disabled. Website wording is maintained directly in GitHub.

### What changes in the interface

The root website address opens a category browser. Visitors can search mod names, summaries, creators and tags; filter by category or loader; show saved mods; and sort by **Recently updated** or **Name A–Z**. Choosing a project opens its individual mod page. Existing uploads are loaded from the same Supabase project. Projects whose every version is marked `demo: true` are excluded from public browsing, and their old links return to the category homepage. If no real projects exist yet, the catalog shows an empty state. Your `content.json` is preserved.

Category placement comes from the project's existing tags. Tags such as `Adventure`, `World generation`, `Technology`, `Magic`, `Performance` and `Utility` match their category; related tags are mapped in `assets/categories.js`. A mod can match more than one category. Unmatched tags appear under **More mods**. No new database category field is required.

The redesign uses a locally hosted Manrope font and interface animations. Reduced-motion preferences disable nonessential movement. Cookie controls load independently of the main app. The first-visit banner offers **Accept cookies**, **Essential only** and **Settings**. Optional preferences control whether the theme and saved mods are remembered between visits; essential sign-in and consent storage stay available. **Cookie settings** in the footer reopens the choices, and `privacy.html` explains browser storage. A saved acceptance or refusal is respected until it expires; use a private window to check the first-visit prompt. This update adds no analytics or tracking scripts.

### Short project addresses

Uploaded community mods use a readable address such as:

```text
https://claudrinth.github.io/Claudrinth/project/fabric-api
```

The portion after `/project/` is the project address, also called its slug. On **Add a Mod**, choose an available address. Later, sign in with the uploading account and open **My mods** to change it. It must be 3–40 characters, using lowercase letters, numbers and single hyphens between words. No leading or trailing hyphens are allowed. Length, format, ownership and uniqueness are enforced by the database when saving.

The migration assigns addresses to existing uploads. If a name is already reserved, the automatic address receives a suffix. Changing an address retains its previous addresses for the same project, so old links keep working and another mod cannot claim them. The editor changes the address, not the stored release file.

Specific tabs add `/versions`, `/gallery` or `/changelog`. Existing community `#m/~…` and `#project=…&tab=…` links still open and switch to the current address when available. Real static projects maintained in `content.json` keep compact links such as `#m/better-tools`; their IDs are edited in GitHub rather than My mods.

**Keep `404.html` beside `index.html`.** GitHub Pages is static hosting: on a direct visit or refresh, the project path first receives the custom 404 response. Its script redirects to the homepage, whose boot script restores the clean project path. JavaScript is required, and HTTP-only clients may observe the first 404. This supports a root-domain site or a single repository subdirectory such as `/Claudrinth/`; it is not a native server rewrite. See [LINKS-UPDATE.md](LINKS-UPDATE.md) and GitHub’s [custom 404 documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-custom-404-page-for-your-github-pages-site).

## 2. GitHub Pages settings

For the existing site, keep:

| Setting | Value |
| --- | --- |
| Repository | `claudrinth/Claudrinth` |
| Source | Deploy from a branch |
| Branch | `main` |
| Folder | `/ (root)` |
| Website | `https://claudrinth.github.io/Claudrinth/` |

Find these settings under **Settings → Pages → Build and deployment**. Save if you change them. GitHub describes this [publishing workflow](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

### Starting a new repository instead

1. Extract the ZIP and create a public repository.
2. Upload the extracted **contents**, including folders, so `index.html` is at the top level. Uploading only the ZIP will not publish its contents.
3. Include the empty `.nojekyll` file. If your file picker hides it, use **Add file → Create new file**, name it `.nojekyll`, and commit it.
4. Commit to `main`, then select **Deploy from a branch → main → / (root)** in Pages settings.
5. Use the website address shown by GitHub. Update the backend URLs to match your new address before enabling sign-in.

GitHub supports uploading files and folders in its [file upload screen](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository).

## 3. Enable Add a Mod uploads

**For a new installation only. Skip this section when uploads already work.** Existing sites need only `backend/migrations/004_project_slugs.sql` for the new addresses; keep their current buckets and GitHub provider. Fresh sites use `backend/schema.sql`, which already includes the address migration.

GitHub Pages hosts the website’s static files. The upload service stores visitor files and project records separately in Supabase. GitHub documents [Pages as static hosting](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages).

Follow the complete [backend setup guide](backend/SETUP.md). It covers:

1. Creating a Supabase project.
2. Applying `backend/schema.sql` to create the database, storage and access policies.
3. Configuring GitHub as the sign-in provider.
4. Adding the correct website and sign-in return URLs, including the `/Claudrinth/` path.
5. Entering the Supabase project URL and **publishable key** in `backend.json`, then committing it to GitHub.

The configuration file has two fields:

```json
{
  "supabaseUrl": "https://YOUR-PROJECT-REF.supabase.co",
  "publishableKey": "sb_publishable_YOUR-PUBLISHABLE-KEY"
}
```

Use the actual values from your project. The publishable key is intended for the website client; a secret or service-role key is not. Keep those private server keys out of the repository.

If both settings are empty, the package remains valid and the site displays its static projects. **Add a Mod** then explains that uploads are not connected. Filling in the file alone is insufficient: the database/storage policies and GitHub sign-in provider must also be configured.

These files prepare the integration. They do not create an external account, configure an external service, or publish changes to your live site automatically.

## 4. How a visitor adds a mod

After the backend is connected:

1. Open **Add a Mod**.
2. Choose **Continue with GitHub** and sign in with a free GitHub account.
3. Enter the mod’s name, an available project address, creator name, summary, description and category/tags.
4. Choose the release file: a compiled **`.jar` or `.zip` up to 25 MiB**.
5. Enter the release version, supported Minecraft versions, loaders, environment and licence.
6. Optionally choose a **PNG, JPEG or WebP icon up to 2 MiB**.
7. Optionally add installation steps, release notes and a message to show before the download.
8. Select **Upload mod** and keep the page open while it uploads.
9. Follow the confirmed result to the published mod page.

Choosing a file alone does not send it. Uploading begins when the form is submitted. The backend checks that the stored files exist before publishing the project. If upload or publication stops partway through, the submitter can retry publication or discard the unfinished draft from the upload page.

Each submission currently creates **one initial release version**. Existing multi-version projects maintained in `content.json` continue to work as before. The discovery catalog loads the newest **250 community mods** as well as the static projects. Older community projects still open through their direct links.

## 5. Change site wording in GitHub

Open `content.json` in GitHub, click the pencil, edit the text and commit. JSON needs commas between properties, quotation marks around text, and no comma after the final property in an object or array.

| Setting | What it changes |
| --- | --- |
| `site.name` | Website name |
| `site.tagline` | Short site tagline |
| `site.repository` | Repository link: `claudrinth/Claudrinth` for this site |
| `site.branch` | Repository branch, normally `main` |
| `site.defaultProject` | Older setting retained for compatibility; the homepage now always opens the category browser |
| `site.download.title` | Default download dialog heading |
| `site.download.message` | Default message before a download |
| `site.download.buttonLabel` | Default download confirmation button wording |
| `projects[0].name` | First static mod’s name |
| `projects[0].description` | Its heading, introduction and description sections |
| `projects[0].versions` | Its files, release notes and compatibility |

Content is displayed as text. A description section can contain `title`, `body` and `bullets`. Each static version can override the site’s download wording with `downloadTitle`, `downloadMessage` and `downloadButtonLabel`; leave the overrides empty or remove them to use the defaults.

Community uploads are stored in Supabase and are not written into `content.json` or the GitHub repository. Their uploaders can edit their own public addresses in **My mods**; site-wide wording remains in GitHub.

## 6. Replace the starter demo with an owner-managed mod

The starter download is a ZIP containing a readme, not a playable Minecraft mod. Demo-only projects stay hidden from public browsing until you add a real release. To replace it:

1. Open the repository’s `downloads` folder.
2. Choose **Add file → Upload files**, upload your compiled mod, and commit.
3. Edit the relevant version in `content.json`. Set `file` to its exact relative path and `fileName` to its filename, for example:

```json
{
  "file": "downloads/my-mod-1.0.0.jar",
  "fileName": "my-mod-1.0.0.jar",
  "fileSize": "2.4 MB",
  "downloadMessage": "Thanks for downloading! Use the matching Minecraft version and loader.",
  "demo": false
}
```

This is a partial example; retain the version’s other properties. Update its name, release date, compatibility and release notes. Replace the demo `downloadTitle`, `downloadMessage` and `downloadButtonLabel`, or leave all three empty to use the site-wide wording.

Filenames are case-sensitive. Use relative paths without a leading slash and a different filename for each release so older versions remain available.

### Larger owner-managed files

GitHub’s browser repository upload limit is **25 MiB per file**. For larger files, create a public GitHub Release, attach the mod, and copy the asset’s direct download URL into the version’s `file` field. The path should look like:

```text
https://github.com/claudrinth/Claudrinth/releases/download/v1.0.0/my-mod-1.0.0.jar
```

Use the link GitHub gives your actual asset. A `/blob/` URL opens a repository viewer and is not the direct file download. Private release assets require access and are unsuitable for public downloads.

Sources: GitHub’s [browser upload limit](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository) and [Release asset documentation](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases). These GitHub limits are separate from the community uploader’s 25 MiB cap.

## 7. Add static versions, projects and images

- **New static version:** add an object to the project’s `versions` array with a unique ID. Put the newest version first; it supplies the main download button.
- **Another static project:** add an object to `projects` with a unique lowercase ID, such as `better-tools`. It appears in the category browser; its direct link is `./#m/better-tools`.
- **Screenshots:** upload images into `assets/`, then set the project’s `gallery` entries with `src`, descriptive `alt` text and `caption`.
- **Project icon:** change the project’s `icon` path.
- **Links:** add entries such as `{ "label": "Source code", "url": "https://github.com/claudrinth/my-mod" }` to the project’s `links` array.

To reuse the website as a GitHub template, select **Settings → General → Template repository**. GitHub documents the [template repository setting](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-template-repository). Each separate website needs its own intended backend configuration.

## Troubleshooting

| Problem | Check |
| --- | --- |
| Git says “not a git repository” | Change into the existing cloned repository before running Git. The extracted update ZIP folder is not a repository. See `LINKS-UPDATE.md`. |
| Homepage still opens a demo mod | Open the root URL, confirm all update files reached the publishing root and the latest Pages deployment finished, then press Ctrl + F5. The new app sends demo-only links home. |
| Clean project link opens GitHub’s generic 404 | Publish the supplied `404.html` beside `index.html`, preserve `/Claudrinth/` and its capital C, and wait for the latest deployment. |
| Project address is unavailable | Choose a 3–40-character address in the allowed format. Current and retained older addresses of another project remain taken. |
| Missing slug/address function or column | Run the full `backend/migrations/004_project_slugs.sql` in the existing Supabase project referenced by `backend.json`. |
| Cookie choices do not appear | Open Cookie settings in the footer to review a saved choice, or a private window to test a new visitor. If neither works, confirm the updated HTML, privacy scripts and styles were deployed together. |
| Manage site still appears | Commit all updated files, confirm the Pages deployment succeeded, then refresh. Include the retired editor stubs. |
| Add a Mod says uploads are not connected | Complete `backend/SETUP.md`, fill both values in `backend.json`, commit and refresh. |
| GitHub sign-in fails or returns to the wrong address | Check the OAuth callback and allowed return URLs from `backend/SETUP.md`. Preserve `/Claudrinth/` and its capital C. |
| An upload fails | Confirm file type and size, sign-in status and backend setup. Keep any returned draft ID and use the page’s retry/discard controls. |
| An uploaded file is not in the catalog | It may be an unpublished draft. Retry publication once its files have uploaded; only published records appear publicly. |
| An older mod is missing from search | Discovery includes the newest 250 community mods. Open its saved direct project link. |
| GitHub shows README content | Open the Pages URL, and ensure `index.html` is at the configured publishing root. |
| Static download returns 404 | Match the uploaded path and filename case; confirm the file was committed and Pages republished. |
| Changes are missing | Check the Pages deployment in Actions, refresh, and confirm the selected branch. |
| A local preview cannot load content | Serve the folder over HTTP instead of double-clicking an HTML file. |

For an optional package check, run `python scripts/validate.py`. It checks file paths, content and configuration shape. It accepts unconfigured backend settings and reports them as such. It does not verify live Supabase access or OAuth, and it does not fetch external downloads; test those after setup. Python’s simple HTTP server does not automatically serve the custom 404 bridge for missing paths; verify clean-link refreshes on GitHub Pages or a preview server configured for that behavior.
