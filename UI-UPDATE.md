# Apply the Claudrinth UI update

Your uploads and GitHub sign-in already work. **Keep that setup: this update needs no Supabase SQL, new project or authentication changes.**

## What this update changes

- The default page becomes a category browser with mod search and filters.
- A refreshed layout, locally hosted Manrope font and responsive spacing.
- Interface animations that respect reduced-motion settings.
- Short project links; existing long links continue to work.
- Cookie choices and a page explaining browser storage.
- A category selector on Add a Mod. It uses the existing tags field, so the database setup stays the same.

## 1. Extract the update

Extract **Claudrinth-UI-Update.zip** into your Downloads folder. The folder should contain `index.html`, `add-mod.html`, `privacy.html` and `assets` directly inside it.

The update deliberately excludes **`backend.json`, `content.json`, `downloads/` and the backend SQL**. Keep those existing files. Use this update ZIP for your working site, not the full fresh-install template.

## 2. Open your existing Git repository

In **Command Prompt**, run:

```cmd
cd /d "%USERPROFILE%\Downloads\Claudrinth"
git status
```

This is the cloned repository folder used for your previous push. If you cloned it somewhere else, replace that path with your actual repository folder.

If Git says **not a git repository**, stop here and locate the folder containing your existing website and hidden `.git` folder. Do not run `git init` inside the extracted update folder.

If `git status` reports a clean working tree, bring in any changes you made on GitHub before copying the update:

```cmd
git pull --ff-only
```

If it reports uncommitted changes or a pull error, keep your files and resolve that message before continuing. Do not discard changes or force-push.

## 3. Copy the update into the repository

With the repository still open in Command Prompt:

```cmd
xcopy "%USERPROFILE%\Downloads\Claudrinth-UI-Update\*" "." /E /I /Y
git status
```

This replaces the interface files in the repository, preserving the folder structure. Your configured `backend.json`, existing mod content and downloads are not part of the update and should not appear as changed by this copy.

If the ZIP was extracted into an extra nested folder, use the path to the inner folder containing `index.html` in the `xcopy` command.

## 4. Commit and push

```cmd
git add -A
git commit -m "Refresh Claudrinth browsing and design"
git push
```

Wait for the Pages deployment to finish in GitHub's **Actions** tab. Then open:

<https://claudrinth.github.io/Claudrinth/>

Press **Ctrl + F5** if the old layout is cached. Open that root address without an old mod fragment to see the category homepage.

## 5. Check the update

1. Browse a category and search for a mod.
2. Open an existing uploaded mod and test its download.
3. Use Share and confirm the link uses `#m/…` instead of `#project=…&tab=…`.
4. Choose **Accept cookies**, **Essential only** or **Settings**, then reopen **Cookie settings** from the footer. Optional choices control remembered themes and saved mods; essential login continues to work.
5. Open Add a Mod and confirm your existing sign-in still works.

Community links are shortened by representing the complete project ID in 22 URL-safe characters. No IDs are truncated, and previously shared links still work. Your existing Supabase data and files stay where they are.

The update package is ready to upload; it does not push to GitHub or change the live site by itself.
