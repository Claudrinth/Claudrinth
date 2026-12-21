# Set up your Claudrinth website

## 1. Put the template on GitHub

1. Extract the downloaded ZIP.
2. On GitHub, create a repository named `claudrinth`. Choose **Public** for the straightforward GitHub Free Pages setup.
3. Open the new repository and choose **uploading an existing file**. If it already has files, choose **Add file → Upload files**.
4. Drag the extracted files and folders into the upload area. Upload the **contents**, not the ZIP and not an extra enclosing `claudrinth` folder. The first level should show `index.html`, `editor.html`, `content.json`, `assets/` and `downloads/`.
5. Commit the upload to `main`. If GitHub offers a new branch or requires a pull request, merge that change into `main` before continuing.
6. Include the empty `.nojekyll` file. If your file picker hides it, use **Add file → Create new file**, name the file `.nojekyll`, and commit it. It tells Pages to serve the static files directly.

GitHub supports uploading files and folders in its [file upload screen](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository).

## 2. Turn on the website

1. Open the repository's **Settings**.
2. Open **Pages** in the sidebar.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
4. Set the branch to **main** and the folder to **/ (root)**.
5. Click **Save**.
6. When the deployment finishes, use the **Visit site** link shown in Pages settings.

GitHub documents [these publishing settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site). The site URL for a normal project repository is `https://YOUR-USERNAME.github.io/claudrinth/`. Renaming the repository changes that URL. Internal links in this template are relative, so the template supports both a project folder and a root domain.

## 3. Change the name and wording

Open `content.json` in GitHub, click the pencil to edit it, and change the text between quotation marks. Commit the edit when finished. JSON needs commas between properties and no comma after the last property in an object or array.

Key settings:

| Setting | What it changes |
| --- | --- |
| `site.name` | Website name, initially `Claudrinth` |
| `site.tagline` | Short site description |
| `site.repository` | Your GitHub `owner/repository`, for example `alex/claudrinth` |
| `site.branch` | Branch used by the editor's GitHub links, normally `main` |
| `site.defaultProject` | Project ID to show when the page opens |
| `site.download.title` | Default download dialog heading |
| `site.download.message` | Default message before a download |
| `site.download.buttonLabel` | Default download confirmation button wording |
| `projects[0].name` | First mod's display name |
| `projects[0].summary` | Short mod description |
| `projects[0].description` | Main description heading, introduction and sections |
| `projects[0].versions` | Available files, compatibility and changelog |

Content is treated as text, so you do not need to write HTML. A project's `description.sections` can contain a heading (`title`), paragraph text (`body`) and a list (`bullets`).

Each version can override the default download wording using `downloadTitle`, `downloadMessage` and `downloadButtonLabel`. Leave overrides empty or remove them to use the site defaults.

## 4. Upload your actual mod

1. In the GitHub repository, open the `downloads` folder.
2. Choose **Add file → Upload files** and upload your compiled mod, for example `my-mod-1.0.0.jar`.
3. Commit the upload to `main`.
4. Edit the corresponding version in `content.json`. Set `file` to `downloads/my-mod-1.0.0.jar` and `fileName` to `my-mod-1.0.0.jar`.
5. Update the project name, version number, release date, supported Minecraft versions, loaders and changelog to match the uploaded file. Update the displayed `fileSize`, or leave it empty.
6. Once a real mod has been uploaded and linked, set `demo` to `false`. Replace the demo `downloadTitle`, `downloadMessage` and `downloadButtonLabel`, or leave all three empty to use the site-wide download wording.
7. Commit the changes. After Pages republishes, open your site and test the download.

For example, these fields inside an existing version could be changed to:

```json
{
  "file": "downloads/my-mod-1.0.0.jar",
  "fileName": "my-mod-1.0.0.jar",
  "fileSize": "2.4 MB",
  "downloadMessage": "Thanks for downloading! Put this file in your mods folder and use the matching Minecraft version and loader.",
  "demo": false
}
```

This is a partial example: keep the version's other fields. Filenames are case-sensitive on the published site. Use a relative path without a starting slash. Use a distinct filename for each release so older versions keep working.

### Larger files: use GitHub Releases

GitHub's browser repository upload limit is **25 MiB per file**. For a larger mod, create a public release in the repository, attach the mod as a release asset, and publish the release. Copy the asset's **download link**, then paste that HTTPS URL into the version's `file` field. Keep `fileName` as the desired filename.

A direct asset URL looks like this:

```text
https://github.com/YOUR-USERNAME/claudrinth/releases/download/v1.0.0/my-mod-1.0.0.jar
```

Use the actual link GitHub gives your uploaded asset. A repository `/blob/` URL opens a file viewer and is not a direct mod download. A private repository's release asset will require access and will not work for everyone.

GitHub documents the [25 MiB browser upload limit](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository) and requires [each Release asset to be under 2 GiB](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases). Its [published Pages site limit is 1 GB](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), so keeping larger binaries in Releases helps the website stay small. Limits checked against GitHub's documentation on 21 December 2026.

## 5. Use the visual editor

1. On the published website, open **Manage site**, or add `editor.html` to its URL.
2. Edit the site, project and version fields.
3. You can choose a mod file from your computer to fill its filename, relative download path and size. The file stays on your computer until you upload it to GitHub.
4. Export `content.json` from the editor.
5. In GitHub, upload the exported file at the repository root to replace the existing `content.json`, then commit. If your browser named the export `content (1).json`, rename it to `content.json` first.
6. Upload any newly selected mod files into `downloads/` and any new images into `assets/`.

The editor is a browser-based helper, not a signed-in admin panel. Its drafts stay in your browser; other visitors cannot use it to write to your GitHub repository. Publish by committing the exported file through GitHub. The editor's GitHub buttons work after you set `site.repository` and `site.branch`.

## 6. Add versions, projects and screenshots

**New version:** add an entry to the relevant `versions` array, or use the editor's version controls. Give it a unique `id` within that project. Put the newest version first; the first entry supplies the main download. Older versions remain available in **Versions**.

**Another mod:** duplicate a project in the editor or add an object to the `projects` array. Give it a unique lowercase `id`, such as `better-tools`. It will appear in discovery/search. Update `site.defaultProject` if you want it to become the initial page.

**Screenshots:** upload images into `assets/`. Change a project's `gallery` entries to use those image paths, and add descriptive `alt` text and a `caption`. Change `icon` to replace the project icon. Example:

```json
{
  "src": "assets/my-mod-screenshot.png",
  "alt": "The mod's new tool menu open in a Minecraft world",
  "caption": "The new tool menu"
}
```

**Links:** populate a project's `links` array with objects such as `{ "label": "Source code", "url": "https://github.com/YOUR-USERNAME/my-mod" }`.

## 7. Make the repository reusable

To show GitHub's **Use this template** button, open the repository's **Settings → General** and select **Template repository**. This lets you create additional websites from the same files. GitHub explains the [template repository setting here](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-template-repository).

## Troubleshooting

| Problem | Check |
| --- | --- |
| GitHub shows a README instead of the website | Use the Pages URL, not the repository URL. Ensure `index.html` is at the selected publishing root. |
| Page says it cannot load content | Confirm `content.json` exists at the root and contains valid JSON. Local previews need an HTTP server. |
| Download returns 404 | Match the exact uploaded path and capitalisation. Check that the file was committed and Pages has republished. |
| Changes are missing | Check the Pages deployment under the repository's Actions tab, then refresh the published page. Confirm you edited the configured branch. |
| GitHub editor buttons do not open your repository | Set `site.repository` to `owner/repository` without an `https://` prefix, and set the correct branch. |
| The file picked in the visual editor is not downloadable | Picking the file fills metadata only. Upload the file to GitHub separately. |
| Someone else's browser does not see your editor draft or bookmarks | Drafts and bookmarks are local to each browser. Commit exported content to publish changes for everyone. |

For an optional pre-publication check, run `python scripts/validate.py` from the extracted folder. It checks required files, content structure and local image/download paths. It reports remote URLs without fetching them; test those links yourself after publication.
