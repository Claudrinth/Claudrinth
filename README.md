# Claudrinth

A Minecraft mod website on GitHub Pages, with a category homepage and **Add a Mod** for community uploads through Supabase and GitHub sign-in. The website uses plain HTML, CSS and JavaScript; publishing it does not need a build step.

**Existing site:** <https://claudrinth.github.io/Claudrinth/>

**Updating your working site:** follow [UI-UPDATE.md](UI-UPDATE.md). The UI update preserves your configured upload service and needs no Supabase SQL or authentication setup to be repeated.

**Starting a new site:** use the full template package and [SETUP.md](SETUP.md), then [backend/SETUP.md](backend/SETUP.md). Applying a ZIP does not publish the site automatically.

## Included

- A category homepage with searchable, filterable mod listings.
- Refreshed Claudrinth branding, responsive dark/light themes and a locally hosted Manrope font.
- Interface animations that respect the visitor's reduced-motion preference.
- Short project links, with support for previously shared long links.
- Cookie choices and a page explaining browser storage.
- Project descriptions, gallery, changelog, compatibility and version downloads.
- Discovery/search and bookmarks saved in the visitor’s browser.
- Editable download wording for owner-managed projects in `content.json`.
- An **Add a Mod** page with GitHub sign-in, a real file upload, progress and confirmed success.
- Community project storage in Supabase, with one initial version per submission.
- Original SVG artwork that can be replaced with your screenshots and icons.

The public **Manage site** editor has been removed. The previous editor only produced a local draft; it could not publish changes to your GitHub repository. Retired `editor.html` and `assets/editor.js` files are included so copying this update over the old template also disables the old entry points.

The supplied starter download is **a demo ZIP containing a readme, not a Minecraft mod**. Its game versions and loader labels are examples. Replace it with your real project before presenting it as a playable mod.

## Update your existing working site

1. Extract `Claudrinth-UI-Update.zip`. Use the full template ZIP only for a new site.
2. Copy its contents into your local `Claudrinth` repository, allowing updated files to replace their old versions. Keep the folder structure intact.
3. Keep your current `backend.json`, `content.json` and downloads. These are omitted from the UI update ZIP, along with the backend SQL. Do not replace your working configuration with the full template's blank defaults.
4. Commit and push the updated files:

```bash
git add -A
git commit -m "Refresh Claudrinth browsing and design"
git push
```

GitHub Pages publishes the selected branch. Keep **Settings → Pages → Deploy from a branch → main → / (root)** for this site. See GitHub’s [branch publishing instructions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

The ZIP itself is not a Git repository. Run Git commands inside your existing cloned repository, not inside the extracted update folder. [UI-UPDATE.md](UI-UPDATE.md) contains the Windows Command Prompt commands for copying the update into the correct folder.

## Homepage and short links

The website's root opens the category browser instead of a single mod. Projects still have their own pages, with description, gallery, changelog and version tabs. The older `site.defaultProject` setting is accepted for compatibility, but it no longer selects the landing page.

Visitors can search mod names, summaries, creators and tags; filter by category or loader; show saved mods; and sort by **Recently updated** or **Name A–Z**. Categories are based on existing tags, so no new database field is needed. A project can appear in more than one matching category; unmatched tags appear under **More mods**.

Static project links use a readable form such as `./#m/starter-mod`. Community links use `./#m/~Ej5FZ-ibEtOkVkJmFBdAAA`: the 22-character code preserves the full existing ID, so shortening the URL does not rename a mod or require a database migration. Optional tabs add `/versions`, `/gallery` or `/changelog`. Previously shared `#project=…&tab=…` links still open the same project.

The first-visit banner offers **Accept cookies**, **Essential only** and **Settings**. Optional preferences control whether the theme and saved mods are remembered between visits; essential consent and sign-in storage remain available. **Cookie settings** in the footer reopens those choices. No analytics or tracking scripts are added. The font is served from `assets/fonts/` and does not require a Google Fonts request.

## Connect visitor uploads once — new installations only

**Skip this section if your uploads and GitHub sign-in already work.** The UI update uses the same existing tables, functions, file buckets and configuration.

Follow [backend/SETUP.md](backend/SETUP.md) to create the Supabase database/storage setup, enable GitHub sign-in and configure the allowed website URLs. Then fill in `backend.json`:

```json
{
  "supabaseUrl": "https://YOUR-PROJECT-REF.supabase.co",
  "publishableKey": "sb_publishable_YOUR-PUBLISHABLE-KEY"
}
```

Use the **publishable** key. A secret/service-role key must never be placed in the website. Until both settings and the backend setup are complete, **Add a Mod** shows that uploads are not connected. The static projects continue to work.

Once connected, anyone with a free GitHub account can sign in and submit a mod. The form accepts a `.jar` or `.zip` up to **25 MiB**, plus an optional PNG/JPEG/WebP icon up to **2 MiB**. A project becomes public only after its stored files pass the publication checks. An unfinished upload remains a draft that its submitter can retry publishing or discard.

The catalog includes the newest **250 community mods** alongside the projects in `content.json`. Older community projects remain accessible through their direct links. Community submissions currently create one initial version; the existing version lists for static projects are unchanged.

## Owner edits

| Change | File or place |
| --- | --- |
| Site name, static mod pages and download messages | Edit `content.json` in GitHub |
| Owner-managed mod binaries | `downloads/`, or a direct public GitHub Release asset URL |
| Static project icon/gallery | Upload into `assets/`, then update the paths in `content.json` |
| Category placement | Project tags, matched by the category definitions in `assets/browse.js` |
| Colours, spacing and fonts | `assets/styles.css`, `assets/redesign.css`, `assets/fonts/` |
| Header/footer structure | `index.html` |
| Visitor uploads and community catalog | Supabase, configured through `backend.json` |
| Upload/login service setup | Follow `backend/SETUP.md` |

## Optional local checks

With Python 3 installed, run these commands in the website folder:

```bash
python scripts/validate.py
python -m http.server 8000
```

Open `http://localhost:8000/` for the website or `http://localhost:8000/add-mod.html` for the upload page. Stop the server with Ctrl+C. Some systems use `python3` instead of `python`. GitHub sign-in also needs the local callback URL allowed in the backend setup before it can work in a local preview.

The validator checks packaged files, content structure, filename case and backend configuration shape. Empty backend settings are permitted and reported as not connected. It does not connect to Supabase or verify the database policies, OAuth settings or remote downloads. Serve the site over HTTP; opening an HTML file directly can block JavaScript modules and JSON loading.

Code is provided under the [MIT licence](LICENSE). Mods and images retain their own licences. Claudrinth is an independent project and is not affiliated with Modrinth, Mojang or Microsoft.
