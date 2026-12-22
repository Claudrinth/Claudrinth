# Claudrinth JAR upload fix — v5.4.1

## The error you reported

“A requested file or directory could not be found at the time an operation was processed” is Chromium's local File API NotFoundError message. It indicates that a selected file could not be found when the browser tried to read it. It does not, by itself, establish a missing Supabase bucket or a migration problem.

The original replacement uploader read the file header, waited for account checks and a replacement reservation, and then uploaded another disk-backed slice. The fix reads the full file once before reserving any upload, validates those exact bytes, and uploads a separate in-memory Blob. That removes the later dependency on the original local file.

A file that is already unavailable on the first read still needs to be selected again. The site now explains that clearly, clears the unusable selection and keeps your entered version. It does not reserve an upload or change your existing download/check when the initial read fails.

## Retry with a local JAR

1. Save the actual `.jar` into an available folder such as Downloads. If you are viewing it inside another ZIP, extract it first. If your selected location is cloud-synced, ensure the file is downloaded locally.
2. Refresh Claudrinth and open **My mods** or **Moderation → Replace mod file**.
3. Click **Choose File** and select that JAR again. Keep it in place while it is being read. Enter the release version and upload.
4. If an earlier attempt left an unfinished upload, use **Finish replacement** only when the file reached Storage, or use the explicit discard controls for that unfinished entry before starting again.

## Install this fix

If you already ran migration 007 for file replacement, **no further SQL is needed**. This archive also carries the unchanged migration for people who have not installed the original feature.

Extract the updated ZIP. Open the extracted folder that directly contains `admin.html`, `index.html` and `assets`. Type `cmd` in File Explorer's address bar and press Enter. This works even if Windows adds `(1)` to the extracted folder's name.

```bat
xcopy ".\*" "%USERPROFILE%\Downloads\Claudrinth\" /E /I /Y
cd /d "%USERPROFILE%\Downloads\Claudrinth"
findstr /C:"5.4.1-file-upload-fix" admin.html
git status
```

Check that files were copied and Git lists changes, then:

```bat
git add -A
git commit -m "Fix reading JAR files during replacement"
git push
```

Wait for GitHub Pages to finish deploying and press **Ctrl+F5** on My mods/Moderation. The module URLs were updated so the new upload code loads. Your backend configuration, project data and uploaded media are not included in the patch.

## Virus-check behavior

A successful replacement still clears the previous check in the database. A moderator must scan the new file before applying the badge again. Failed local reads leave the existing file and check unchanged. This remains a manual check workflow and does not add an antivirus engine.

## Technical references

- Chromium exact error mapping: https://chromium.googlesource.com/chromium/src/+/494419358caf690316f160a1f27d9e771a14c033/third_party/blink/renderer/core/fileapi/file_error.cc
- W3C File API, file-reading errors and arrayBuffer: https://www.w3.org/TR/FileAPI/

Verification results are recorded separately in FILE-REPLACEMENT-TESTS.md. This package does not deploy to GitHub or change a live Supabase project automatically.
