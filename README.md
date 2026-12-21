# Claudrinth

A ready-to-edit Minecraft mod website for GitHub Pages. It uses plain HTML, CSS, JavaScript and one content file. There is no installation or build step for publishing.

**Start with [SETUP.md](SETUP.md).** It covers putting this template on GitHub, turning on Pages, adding your mod and changing the download message.

## Included

- Your own Claudrinth branding and responsive dark/light themes.
- Project descriptions, gallery, changelog, compatibility and version downloads.
- Multiple projects with discovery/search and browser-local bookmarks.
- A download dialog with editable messages and per-version files.
- A visual editor at `editor.html` that exports a replacement `content.json`.
- Original SVG artwork that you can replace with your screenshots and icon.

The supplied download is **a demo ZIP containing a readme, not a Minecraft mod**. Upload your actual `.jar`, `.zip` or other release file before presenting it as a real mod download. The sample game versions and loaders are example metadata; set them to match your mod.

## Quick start

1. Extract the template ZIP on your computer.
2. Create a public GitHub repository, for example `claudrinth`.
3. Upload the extracted **contents** so `index.html` is at the repository root. Keep the `assets`, `downloads` and `scripts` folders intact.
4. Go to **Settings → Pages → Deploy from a branch → main → / (root) → Save**.
5. Open the URL GitHub provides. For a repository named `claudrinth`, it normally looks like `https://YOUR-USERNAME.github.io/claudrinth/`.

This uses GitHub's [branch publishing workflow](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site). No custom Actions workflow is needed.

## What to edit

| Change | File or setting |
| --- | --- |
| Site name, mod names, descriptions, downloads and messages | `content.json` |
| Mod binaries | Upload into `downloads/`, or use a public GitHub Release asset URL |
| Project icon and gallery | Upload images into `assets/`, then update their paths in `content.json` |
| Colours, spacing and fonts | `assets/styles.css` |
| Header/footer structure | `index.html` |
| Website behaviour | `assets/app.js` |
| Visual editor | Open `editor.html` on your published site |

The editor changes a draft in your browser and exports JSON. To publish it, replace `content.json` in GitHub and commit the change. Choosing a mod file in the editor fills in its filename and path; **you still upload the file to GitHub separately**.

Set `site.repository` to `YOUR-USERNAME/claudrinth` and `site.branch` to `main` to enable the editor's GitHub shortcuts. Repository access is handled by GitHub when you follow those links. The template does not need an access token.

## Preview and check locally (optional)

With Python 3 installed, open a terminal in this folder:

```bash
python scripts/validate.py
python -m http.server 8000
```

Open `http://localhost:8000/` for the website or `http://localhost:8000/editor.html` for the editor. Stop the server with Ctrl+C. Some systems use `python3` instead of `python`.

Serve the folder over HTTP for local preview. Opening `index.html` directly as a `file://` URL can block JavaScript modules and loading the content file. Python is only an optional local preview tool; visitors and GitHub Pages do not need it.

The validator checks the content structure and local file references, including filename case. It does not download or verify remote Release assets.

## How storage works

The published website reads `content.json` and serves the files you provide. It does not run a server or collect uploads. Bookmarks, theme preferences and editor drafts are stored in the current browser. It has no account system, global follower/download counter or shared visitor database.

Code is provided under the [MIT licence](LICENSE). Your uploaded mods and images keep their own licences. Update project licence labels and author details before publishing. Claudrinth is an independent template and is not affiliated with Modrinth, Mojang or Microsoft.
