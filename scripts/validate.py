#!/usr/bin/env python3
"""Validate Claudrinth's content and packaged local files. No dependencies."""

from __future__ import annotations

import argparse
from datetime import date
import json
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urlsplit


class Validator:
    def __init__(self, root: Path):
        self.root = root.resolve()
        self.errors: list[str] = []
        self.external: set[str] = set()
        self.checked_files: set[str] = set()
        self.notes: list[str] = []

    def fail(self, location: str, message: str) -> None:
        self.errors.append(f"{location}: {message}")

    def obj(self, value, location: str) -> dict:
        if not isinstance(value, dict):
            self.fail(location, "must be an object")
            return {}
        return value

    def text(self, value, location: str, required: bool = True) -> bool:
        if not isinstance(value, str) or (required and not value.strip()):
            self.fail(location, "must be a non-empty string" if required else "must be a string")
            return False
        return True

    def items(self, value, location: str, nonempty: bool = False) -> list:
        if not isinstance(value, list):
            self.fail(location, "must be an array")
            return []
        if nonempty and not value:
            self.fail(location, "must contain at least one item")
        return value

    def texts(self, value, location: str) -> None:
        for index, item in enumerate(self.items(value, location)):
            self.text(item, f"{location}[{index}]")

    def iso_date(self, value, location: str) -> None:
        if not self.text(value, location):
            return
        try:
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
                raise ValueError
            date.fromisoformat(value)
        except ValueError:
            self.fail(location, "must be a valid YYYY-MM-DD date")

    def unique_id(self, value, location: str, seen: set[str], *, version: bool = False) -> None:
        if not self.text(value, location):
            return
        pattern = r"[A-Za-z0-9._-]+" if version else r"[a-z0-9]+(?:-[a-z0-9]+)*"
        if not re.fullmatch(pattern, value):
            self.fail(location, "use letters, numbers, dots, underscores or hyphens" if version else "use lowercase letters, numbers and single hyphens")
        if value in seen:
            self.fail(location, f"duplicate id {value!r}")
        seen.add(value)

    def url(self, value, location: str, *, local_file: bool = False) -> None:
        if not self.text(value, location):
            return
        if any(ord(ch) < 32 for ch in value) or "\\" in value:
            self.fail(location, "contains control characters or backslashes")
            return
        try:
            parsed = urlsplit(value)
        except ValueError:
            self.fail(location, "is not a valid URL or relative path")
            return
        if parsed.scheme:
            if parsed.scheme.lower() != "https" or not parsed.hostname or parsed.username or parsed.password:
                self.fail(location, "external URLs must use HTTPS without credentials")
                return
            self.external.add(value)
            return
        if parsed.netloc or value.startswith("/"):
            self.fail(location, "use a relative path without a leading slash, or an HTTPS URL")
            return
        decoded_path = unquote(parsed.path)
        if not decoded_path or "\\" in decoded_path or any(ord(ch) < 32 for ch in decoded_path):
            self.fail(location, "invalid relative path")
            return
        segments = decoded_path.split("/")
        if decoded_path.startswith("/") or ".." in segments:
            self.fail(location, "relative paths must stay within the website folder")
            return
        if not local_file:
            return
        # Walk using exact names to detect mismatches on case-insensitive hosts.
        current = self.root
        for segment in segments:
            if segment in ("", "."):
                continue
            if not current.is_dir():
                self.fail(location, f"missing local file {decoded_path!r}")
                return
            names = {entry.name: entry for entry in current.iterdir()}
            if segment not in names:
                close = next((name for name in names if name.casefold() == segment.casefold()), None)
                hint = f" (case mismatch: found {close!r})" if close else ""
                self.fail(location, f"missing local file {decoded_path!r}{hint}")
                return
            current = names[segment]
        try:
            current.resolve().relative_to(self.root)
        except ValueError:
            self.fail(location, "file resolves outside the website folder")
            return
        if not current.is_file():
            self.fail(location, f"not a regular file: {decoded_path!r}")
            return
        self.checked_files.add(decoded_path)

    def backend_config(self) -> None:
        try:
            raw = (self.root / "backend.json").read_text(encoding="utf-8-sig")
            config = json.loads(raw)
        except (OSError, UnicodeError, json.JSONDecodeError) as exc:
            self.fail("backend.json", str(exc))
            return
        if not isinstance(config, dict):
            self.fail("backend.json", "must be an object")
            return
        # Report only field names and checks, never key values.
        if any(isinstance(value, str) and value.strip().startswith("sb_secret_") for value in config.values()):
            self.fail("backend.json", "contains a secret server key; remove it and use only the publishable key")
        project_url = config.get("supabaseUrl")
        publishable_key = config.get("publishableKey")
        valid_url_type = self.text(project_url, "backend.supabaseUrl", required=False)
        valid_key_type = self.text(publishable_key, "backend.publishableKey", required=False)
        if not valid_url_type or not valid_key_type:
            return
        project_url = project_url.strip()
        publishable_key = publishable_key.strip()
        if not project_url and not publishable_key:
            self.notes.append("Backend is not connected: both settings are empty. Static projects work; Add a Mod requires backend setup.")
            return
        if not project_url or not publishable_key:
            self.fail("backend.json", "configure both supabaseUrl and publishableKey, or leave both empty")
            return
        try:
            parsed = urlsplit(project_url)
            is_project_url = (
                parsed.scheme == "https"
                and re.fullmatch(r"[a-z0-9-]+\.supabase\.co", parsed.hostname or "")
                and not parsed.username and not parsed.password
                and parsed.port is None
                and parsed.path in ("", "/")
                and not parsed.query and not parsed.fragment
            )
        except ValueError:
            is_project_url = False
        if not is_project_url:
            self.fail("backend.supabaseUrl", "must be an HTTPS project URL at a subdomain of supabase.co, without a path, port or credentials")
        if not re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]+", publishable_key):
            self.fail("backend.publishableKey", "must be a Supabase publishable key beginning with sb_publishable_; server secrets are not supported")
        self.notes.append("Backend configuration shape checked. Live database, storage and OAuth setup were not contacted.")

    def run(self) -> None:
        required_files = (
            "index.html", "404.html", "editor.html", "content.json", ".nojekyll",
            "projects.html", "assets/boot.js", "assets/projects.js", "assets/projects.css",
            "backend/migrations/004_project_slugs.sql",
            "assets/app.js", "assets/shared.js", "assets/styles.css",
            "assets/editor.js", "add-mod.html", "assets/add-mod.js",
            "assets/add-mod.css", "assets/backend.js", "assets/vendor/supabase.js",
            "assets/routes.js", "assets/browse.js", "assets/privacy.js",
            "assets/privacy.css", "assets/redesign.css", "privacy.html",
            "assets/fonts/manrope-variable.woff2", "assets/fonts/MANROPE-LICENSE.txt", "assets/categories.js",
            "backend.json", "backend/schema.sql",
        )
        for filename in required_files:
            self.url(filename, "package", local_file=True)
        self.backend_config()
        try:
            raw = (self.root / "content.json").read_text(encoding="utf-8-sig")
            data = json.loads(raw)
        except (OSError, UnicodeError, json.JSONDecodeError) as exc:
            self.fail("content.json", str(exc))
            return
        data = self.obj(data, "content.json")
        if type(data.get("schemaVersion")) is not int or data.get("schemaVersion") != 1:
            self.fail("schemaVersion", "must be 1")
        site = self.obj(data.get("site"), "site")
        self.text(site.get("name"), "site.name")
        for key in ("tagline", "description", "announcement", "branch"):
            if key in site:
                self.text(site[key], f"site.{key}", required=False)
        repo = site.get("repository", "")
        if self.text(repo, "site.repository", required=False) and repo:
            if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repo):
                self.fail("site.repository", "use owner/repository without a URL prefix")
        download = self.obj(site.get("download"), "site.download")
        for key in ("title", "message", "buttonLabel"):
            self.text(download.get(key), f"site.download.{key}")
        project_ids: set[str] = set()
        for pindex, raw_project in enumerate(self.items(data.get("projects"), "projects", nonempty=True)):
            location = f"projects[{pindex}]"
            project = self.obj(raw_project, location)
            self.unique_id(project.get("id"), f"{location}.id", project_ids)
            for key in ("name", "summary", "author"):
                self.text(project.get(key), f"{location}.{key}")
            for key in ("tags", "gameVersions", "loaders", "install"):
                if key in project:
                    self.texts(project[key], f"{location}.{key}")
            if "updated" in project and project["updated"]:
                self.iso_date(project["updated"], f"{location}.updated")
            if project.get("icon"):
                self.url(project["icon"], f"{location}.icon", local_file=True)
            description = self.obj(project.get("description"), f"{location}.description")
            for key in ("headline", "intro"):
                if key in description:
                    self.text(description[key], f"{location}.description.{key}", required=False)
            for sindex, raw_section in enumerate(self.items(description.get("sections", []), f"{location}.description.sections")):
                sloc = f"{location}.description.sections[{sindex}]"
                section = self.obj(raw_section, sloc)
                for key in ("title", "body"):
                    if key in section:
                        self.text(section[key], f"{sloc}.{key}", required=False)
                if "bullets" in section:
                    self.texts(section["bullets"], f"{sloc}.bullets")
            for gindex, raw_image in enumerate(self.items(project.get("gallery", []), f"{location}.gallery")):
                gloc = f"{location}.gallery[{gindex}]"
                image = self.obj(raw_image, gloc)
                self.url(image.get("src"), f"{gloc}.src", local_file=True)
                self.text(image.get("alt"), f"{gloc}.alt")
                if "caption" in image:
                    self.text(image["caption"], f"{gloc}.caption", required=False)
            for lindex, raw_link in enumerate(self.items(project.get("links", []), f"{location}.links")):
                lloc = f"{location}.links[{lindex}]"
                link = self.obj(raw_link, lloc)
                self.text(link.get("label"), f"{lloc}.label")
                self.url(link.get("url"), f"{lloc}.url")
            version_ids: set[str] = set()
            for vindex, raw_version in enumerate(self.items(project.get("versions"), f"{location}.versions", nonempty=True)):
                vloc = f"{location}.versions[{vindex}]"
                version = self.obj(raw_version, vloc)
                self.unique_id(version.get("id"), f"{vloc}.id", version_ids, version=True)
                for key in ("name", "version", "fileName"):
                    self.text(version.get(key), f"{vloc}.{key}")
                if version.get("channel") not in ("release", "beta", "alpha"):
                    self.fail(f"{vloc}.channel", "must be release, beta or alpha")
                self.iso_date(version.get("date"), f"{vloc}.date")
                for key in ("gameVersions", "loaders", "changelog"):
                    self.texts(version.get(key, []), f"{vloc}.{key}")
                self.url(version.get("file"), f"{vloc}.file", local_file=True)
                for key in ("fileSize", "downloadMessage", "downloadTitle", "downloadButtonLabel"):
                    if key in version:
                        self.text(version[key], f"{vloc}.{key}", required=False)
                if "demo" in version and not isinstance(version["demo"], bool):
                    self.fail(f"{vloc}.demo", "must be true or false")
        default = site.get("defaultProject")
        if default is not None and (not isinstance(default, str) or (default and default not in project_ids)):
            self.fail("site.defaultProject", "must match an existing project id")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1], help="website root (defaults to the folder containing this template)")
    args = parser.parse_args()
    validator = Validator(args.root)
    validator.run()
    if validator.errors:
        print(f"Validation failed: {len(validator.errors)} problem(s).", file=sys.stderr)
        for error in validator.errors:
            print(f"- {error}", file=sys.stderr)
        return 1
    print(f"Validation passed. Checked {len(validator.checked_files)} local files and content structure.")
    for note in validator.notes:
        print(note)
    if validator.external:
        print(f"{len(validator.external)} external HTTPS URL(s) were not fetched; test those links after publishing.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
