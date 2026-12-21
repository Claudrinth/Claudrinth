# Apply the Claudrinth links and homepage fix

Use **Claudrinth-Links-Fix-Update.zip** for your existing site at <https://claudrinth.github.io/Claudrinth/>.

This update fixes the category homepage, removes demo-only projects from public browsing, corrects the light-mode card colours, and loads cookie controls independently of the main app. Uploaded community mods gain editable addresses such as:

```text
https://claudrinth.github.io/Claudrinth/project/fabric-api
```

`fabric-api` is an example address; choose an available address for your own mod. Your existing uploads, accounts and download files stay in the same Supabase project.

## 1. Run the small database update

1. Extract the update ZIP.
2. Open your **existing Supabase project**, then **SQL Editor → New query**.
3. Open `backend/migrations/004_project_slugs.sql` from the extracted folder. Copy **the entire file** into the query and run it.
4. Wait for **Success. No rows returned**. That is the expected successful result.

This migration adds unique project addresses, assigns an address to existing projects, and enables owners to edit their own addresses. Previous addresses remain reserved for the same project so shared links keep working. It preserves existing files, owners, sign-in settings and storage buckets. It is safe to rerun if needed.

Use this migration for an existing working installation. There is no need to rerun the full fresh-install schema, create another Supabase project, or change the GitHub sign-in provider. If SQL reports an error, keep the exact message and resolve it before continuing.

## 2. Open your actual Git repository

In **Windows Command Prompt**, run:

```cmd
cd /d "%USERPROFILE%\Downloads\Claudrinth"
git status
```

Use the folder you previously cloned and pushed. If it is elsewhere, change that path. The folder must contain the existing website and its hidden `.git` folder; the extracted update folder is not a repository.

When `git status` says the working tree is clean, bring in any edits you made directly on GitHub:

```cmd
git pull --ff-only
```

If Git reports **not a git repository**, locate the real clone before continuing. Do not initialize a new repository inside `Claudrinth-Links-Fix-Update`. If you have uncommitted changes, keep and resolve them before copying the update.

## 3. Copy, commit and push

With Command Prompt still in your real repository:

```cmd
xcopy "%USERPROFILE%\Downloads\Claudrinth-Links-Fix-Update\*" "." /E /I /Y
git status
```

If Windows created another folder inside the extracted folder, use the path to the folder that directly contains `index.html`.

The ZIP deliberately excludes `backend.json`, `content.json`, `downloads/`, vendor libraries and existing images. Your working configuration, content and uploaded assets should remain unchanged. Preserve the `assets/` and `backend/` folder structure. Both **`index.html` and `404.html` must be at the repository root**.

After reviewing the changed files, publish them:

```cmd
git add -A
git commit -m "Fix homepage, cookies and editable project links"
git push
```

Wait for the latest Pages deployment to finish in GitHub’s **Actions** tab. Keep your existing Pages publishing source: **main → / (root)**. Open the root website address and press **Ctrl + F5** to refresh cached files.

### Alternative: upload through GitHub

After running the SQL migration, open the [Claudrinth repository](https://github.com/claudrinth/Claudrinth) and choose **Add file → Upload files**. Drag in the extracted **contents**, including the `assets` and `backend` folders and root-level `404.html`, then commit to the publishing branch. Keep nested files inside their folders. Uploading the ZIP itself, or putting everything inside an extra update folder, does not update the website.

GitHub documents [uploading files and folders](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository).

## 4. Check the published update

1. Open <https://claudrinth.github.io/Claudrinth/>. It should show categories and project search. Demo-only projects should be absent; a catalog with no real projects shows an empty state.
2. Switch to light mode. The green community card should have readable dark text.
3. Open a **private/incognito window** to check the first-visit **Accept cookies** and **Essential only** choices. On a device with an existing choice, use **Cookie settings** in the footer. Reloading should respect the choice you made.
4. Open an existing uploaded mod and test its download and **Share** link. After the migration, its address should use `/project/<address>`.
5. Paste that link into a new tab, then refresh it. It should reopen the same project.
6. Open **My mods**, sign in with the account that uploaded a mod, change its project address and save. Confirm the new link opens and its previous link still reaches the same mod.
7. Check **Add a Mod** with your existing sign-in. The address field should show its preview and availability.

## Choosing an address

The editable part after `/project/` must be **3–40 characters**: lowercase letters, numbers and single hyphens between words, such as `better-tools`. It cannot start or end with a hyphen. An address already used by another project, including a retained older address, cannot be claimed. The server enforces ownership, length, format and uniqueness when saving; the availability preview does not reserve an address on its own.

Existing community links using `#m/~…` or `#project=…` still open and switch to the current clean address when one is available. A project owner can change its address from **My mods**; this does not replace its release file or change the whole website. Real owner-managed projects in `content.json` continue to use compact links such as `#m/better-tools`. Old links to demo-only starter projects return to the category homepage.

## How direct links work on GitHub Pages

GitHub Pages serves static files and supports a [custom `404.html` page](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-custom-404-page-for-your-github-pages-site). It does not provide this app with a native server rewrite for arbitrary `/project/…` paths.

On a direct visit or refresh, this update’s `404.html` receives the missing-path response and redirects to the homepage. The homepage restores the project path and opens the correct mod. The initial request therefore returns **HTTP 404**, followed by the homepage response; the clean address is restored in the browser. JavaScript is required. The bridge supports a root-domain site or one repository subdirectory, such as `/Claudrinth/`. A command-line HTTP check or a crawler that does not run JavaScript may see the initial 404.

If a clean link stays on GitHub’s generic error page, confirm that the update’s `404.html` was published beside `index.html`, the latest deployment succeeded, and the URL contains `/Claudrinth/` with its capital **C**.

The package has not run the migration or deployed your live site automatically. Those changes take effect when you complete the steps above.
