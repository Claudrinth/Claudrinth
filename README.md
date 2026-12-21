# Claudrinth

A Minecraft mod website on GitHub Pages, with a category homepage and **Add a Mod** for community uploads through Supabase and GitHub sign-in. The website uses plain HTML, CSS and JavaScript; publishing it does not need a build step.

**Existing site:** <https://claudrinth.github.io/Claudrinth/>

**Updating your working site:** follow [LINKS-UPDATE.md](LINKS-UPDATE.md). Apply the supplied small database migration, then copy the update into your existing Git repository and push. Keep your working upload configuration and GitHub sign-in settings.

**Starting a new site:** use the full template package and [SETUP.md](SETUP.md), then [backend/SETUP.md](backend/SETUP.md). Applying a ZIP does not publish the site automatically.

## Included

- A category homepage with searchable, filterable mod listings.
- Refreshed Claudrinth branding, responsive dark/light themes and a locally hosted Manrope font.
- Interface animations that respect the visitor's reduced-motion preference.
- Clean community project links such as `/Claudrinth/project/fabric-api`, with support for previously shared links.
- **My mods**, where signed-in owners can choose an available 3–40-character project address.
- Cookie choices and a page explaining browser storage.
- Project descriptions, gallery, changelog, compatibility and version downloads.
- Discovery/search and bookmarks saved in the visitor’s browser.
- Editable download wording for owner-managed projects in `content.json`.
- An **Add a Mod** page with GitHub sign-in, a real file upload, progress and confirmed success.
- Community project storage in Supabase, with one initial version per submission.
- Original SVG artwork that can be replaced with your screenshots and icons.

The public **Manage site** editor has been removed. The previous editor only produced a local draft; it could not publish changes to your GitHub repository. Retired `editor.html` and `assets/editor.js` files are included so copying this update over the old template also disables the old entry points.

The supplied starter download is **a demo ZIP containing a readme, not a Minecraft mod**. Projects whose versions are all marked `demo: true` are hidden from public browsing, and their old links return to the homepage. Replace the file and example metadata with a real mod, and mark its real release `demo: false`, to list it. The update preserves your existing `content.json` and downloads.

## Update your existing working site

Use **Claudrinth-Links-Fix-Update.zip** and the Windows steps in [LINKS-UPDATE.md](LINKS-UPDATE.md):

1. Run the complete `backend/migrations/004_project_slugs.sql` file in the SQL Editor of your existing Supabase project. **Success. No rows returned** is expected.
2. Copy the extracted update contents into your existing cloned `Claudrinth` repository. Preserve the folder structure and include `404.html` beside `index.html`.
3. Keep your current `backend.json`, `content.json`, downloads, vendor libraries and images; the update ZIP excludes them.
4. Review the changes, commit and push:

```bash
git add -A
git commit -m "Fix homepage, cookies and editable project links"
git push
```

Keep **Settings → Pages → Deploy from a branch → main → / (root)** for this site, and wait for the deployment to finish. See GitHub’s [branch publishing instructions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

Run Git commands inside your existing clone, usually `%USERPROFILE%\Downloads\Claudrinth`, rather than inside the extracted update folder. The ZIP does not run SQL or deploy the website automatically. You can also upload its extracted files and folders through GitHub; [LINKS-UPDATE.md](LINKS-UPDATE.md) covers that option.

## Homepage and short links

The website's root opens the category browser. Real projects have their own pages, with description, gallery, changelog and version tabs. Demo-only projects are excluded; if there are no real projects yet, the catalog shows an empty state. The older `site.defaultProject` setting is accepted for compatibility but no longer selects the landing page.

Visitors can search mod names, summaries, creators and tags; filter by category or loader; show saved mods; and sort by **Recently updated** or **Name A–Z**. Categories are based on existing tags, so no new database field is needed. A project can appear in more than one matching category; unmatched tags appear under **More mods**.

After the migration, uploaded community mods use addresses such as `https://claudrinth.github.io/Claudrinth/project/fabric-api`. Optional tabs add `/versions`, `/gallery` or `/changelog`. **My mods** lets the uploader change the address to an available name of 3–40 lowercase letters, numbers and single hyphens between words. The server enforces ownership and uniqueness. Previous addresses remain reserved for the same project and keep opening it.

Older community links using `#m/~…` or `#project=…&tab=…` remain supported and switch to the current address when available. Real projects maintained in `content.json` continue to use compact links such as `./#m/better-tools`; they are not enrolled in the database address registry.

Direct clean links and refreshes use the included `404.html` bridge. GitHub Pages first serves the custom 404 response, which redirects to the homepage; JavaScript then restores the project path and opens the mod. This is not a native server rewrite, so an HTTP-only client may see the initial 404. Keep `404.html` in the publishing root. See [LINKS-UPDATE.md](LINKS-UPDATE.md) for details and GitHub’s [custom 404 documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-custom-404-page-for-your-github-pages-site).

The cookie controls load independently of the main app. The first-visit banner offers **Accept cookies**, **Essential only** and **Settings**. Optional preferences control whether the theme and saved mods are remembered between visits; essential consent and sign-in storage remain available. **Cookie settings** in the footer reopens those choices. A valid earlier acceptance or refusal is respected; use a private window to test a new visitor. No analytics or tracking scripts are added. The font is served from `assets/fonts/` and does not require a Google Fonts request.

## Connect visitor uploads once — new installations only

**Skip this setup section if your uploads and GitHub sign-in already work.** For an existing installation, apply only the migration described above. A fresh installation uses the full template and `backend/schema.sql`, which already includes the address support.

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
| Category placement | Project tags, matched by the definitions in `assets/categories.js` |
| A community mod’s public address | Sign in as its uploader and open **My mods** |
| Colours, spacing and fonts | `assets/styles.css`, `assets/redesign.css`, `assets/fonts/` |
| Header/footer structure | `index.html` |
| Clean-link refresh handling | Root `404.html` and the boot script in `index.html` |
| Visitor uploads and community catalog | Supabase, configured through `backend.json` |
| Upload/login service setup | Follow `backend/SETUP.md` |

## Optional local checks

With Python 3 installed, run these commands in the website folder:

```bash
python scripts/validate.py
python -m http.server 8000
```

Open `http://localhost:8000/` for the website or `http://localhost:8000/add-mod.html` for the upload page. Stop the server with Ctrl+C. Some systems use `python3` instead of `python`. Python’s simple server does not automatically use the custom `404.html` bridge, so test clean-link direct visits and refreshes on Pages or a preview server configured to serve that file for missing paths. GitHub sign-in also needs the local callback URL allowed in the backend setup before it can work in a local preview.

The validator checks packaged files, content structure, filename case and backend configuration shape. Empty backend settings are permitted and reported as not connected. It does not connect to Supabase or verify the database policies, OAuth settings or remote downloads. Serve the site over HTTP; opening an HTML file directly can block JavaScript modules and JSON loading.

Code is provided under the [MIT licence](LICENSE). Mods and images retain their own licences. Claudrinth is an independent project and is not affiliated with Modrinth, Mojang or Microsoft.
