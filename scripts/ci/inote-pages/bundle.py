"""Validate and transfer one inote Pages export. Stdlib only; never extract a Pages tar."""

import argparse
import hashlib
import json
import os
import re
import shutil
import stat
import sys
import tarfile
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

LOCALES = ("zh", "zht", "ja", "en", "id", "vi", "ko", "ms", "fil")
SOURCE = "AdingApkgg/adx-dl"
WORKFLOW = ".github/workflows/build-inote-pages.yml"
TARGET_PREFIX = "AdingApkgg/inote-"
SNAPSHOT_FILES = ("index.json", "cover-palettes.json", "lxns-areas.json", "area-overrides.json")
AREA_CACHE = ".lxns-areas-cache.json"
PAGES_FILES = {"index.html", "404.html", "robots.txt", "sitemap.xml"}
PAGES_LIMIT = 10_000_000_000


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def parse_json(text):
    try:
        return json.loads(text, object_pairs_hook=unique_object)
    except json.JSONDecodeError as error:
        raise ValueError(f"Invalid JSON: {error.msg}") from error


def https_origin(value):
    # Require a canonical ASCII public host, with an optional slash or port.
    if not isinstance(value, str) or not re.fullmatch(r"https://[a-z0-9.-]+(?::[1-9][0-9]{0,4})?/?", value):
        raise ValueError("Expected a canonical HTTPS origin")
    parsed = urlsplit(value)
    label = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
    if not re.fullmatch(rf"{label}(?:\.{label})+", parsed.hostname or "") or parsed.port == 443:
        raise ValueError("Expected a canonical HTTPS origin")
    return f"https://{parsed.netloc}"


def site_map(text):
    values = parse_json(text)
    if not isinstance(values, dict) or values.keys() != set(LOCALES):
        raise ValueError("NEXT_PUBLIC_INOTE_SITE_URLS must contain exactly the nine locale keys")
    origins = {locale: https_origin(values[locale]) for locale in LOCALES}
    if len(set(origins.values())) != len(LOCALES):
        raise ValueError("NEXT_PUBLIC_INOTE_SITE_URLS must contain distinct origins")
    return origins


def locale_for_target(target):
    if target not in {f"{TARGET_PREFIX}{locale}" for locale in LOCALES}:
        raise ValueError("Not an inote Pages target repository")
    return target.removeprefix(TARGET_PREFIX)


@dataclass(frozen=True)
class Release:
    source_sha: str
    run_id: str
    run_attempt: str
    snapshot_sha256: str

    def __post_init__(self):
        if not re.fullmatch(r"[0-9a-f]{40}", self.source_sha):
            raise ValueError("Expected a full lowercase source commit SHA")
        if not re.fullmatch(r"[1-9][0-9]{0,19}", self.run_id):
            raise ValueError("Expected a numeric source run ID")
        if self.run_attempt != "1":
            raise ValueError("Only build attempt 1 is transferable; start a fresh build run instead of rerunning")
        if not re.fullmatch(r"[0-9a-f]{64}", self.snapshot_sha256):
            raise ValueError("Expected a lowercase SHA-256 for the snapshot")


def verify_run(run, release):
    expected = {
        "id": int(release.run_id), "run_attempt": int(release.run_attempt),
        "head_sha": release.source_sha, "status": "completed", "conclusion": "success",
        "event": "workflow_dispatch", "path": WORKFLOW, "head_branch": "main",
    }
    if not isinstance(run, dict) or any(run.get(key) != value for key, value in expected.items()):
        raise ValueError("Source run is not the specified successful manual main build attempt")
    repo = run.get("repository")
    if not isinstance(repo, dict) or repo.get("full_name") != SOURCE:
        raise ValueError("Source run repository does not match")


def sha256(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def regular(file):
    return stat.S_ISREG(file.lstat().st_mode)


def pack_snapshot(directory, output):
    with tarfile.open(output, "w") as archive:
        for name in (*SNAPSHOT_FILES, AREA_CACHE):
            file = directory / name
            if name == AREA_CACHE and not file.exists():
                continue
            if not regular(file):
                raise ValueError(f"Snapshot input is not a regular file: {name}")
            archive.add(file, arcname=name, recursive=False)
    return sha256(output)


def restore_snapshot(file, digest, directory):
    if sha256(file) != digest:
        raise ValueError("Catalog snapshot digest does not match")
    with tarfile.open(file, "r:") as archive:
        members = archive.getmembers()
        names = {member.name for member in members}
        if (not set(SNAPSHOT_FILES) <= names <= {*SNAPSHOT_FILES, AREA_CACHE}
                or len(names) != len(members) or not all(member.isreg() for member in members)):
            raise ValueError("Unexpected catalog snapshot members")
        # Fresh checkout: use the frozen view, including absence of the optional cache.
        (directory / AREA_CACHE).unlink(missing_ok=True)
        for member in members:
            source = archive.extractfile(member)
            if source is None:
                raise ValueError(f"Unreadable snapshot member: {member.name}")
            with source, (directory / member.name).open("wb") as target:
                shutil.copyfileobj(source, target)


class PageMetadata(HTMLParser):
    def __init__(self):
        super().__init__()
        self.lang = None
        self.canonical = []
        self.redirect = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "html":
            self.lang = attrs.get("lang")
        elif tag == "link" and attrs.get("rel") == "canonical":
            self.canonical.append(attrs.get("href"))
        elif tag == "meta" and (attrs.get("http-equiv") or "").lower() == "refresh":
            self.redirect = True


def verify_page(archive, member, lang, canonical):
    with archive.extractfile(member) as stream:
        body = stream.read(16 << 20)
        if stream.read(1):
            raise ValueError(f"Page is too large to inspect: {member.name}")
    page = PageMetadata()
    page.feed(body.decode("utf-8"))
    page.close()
    if page.lang != lang:
        raise ValueError(f"Unexpected HTML lang in {member.name}: expected {lang}")
    if page.redirect or page.canonical not in ([canonical], [canonical + "/"]):
        raise ValueError(f"Expected a real page with canonical {canonical}/ in {member.name}")


def inspect_pages_tar(file, locale=None, origin=None):
    size = file.stat().st_size
    if not regular(file) or not 1024 <= size < PAGES_LIMIT or size % 512:
        raise ValueError("Expected a regular, uncompressed Pages tar below 10 GB")
    entries = {}
    with tarfile.open(file, "r:") as archive:
        for member in archive:
            name = member.name.removeprefix("./")
            if name == "." and member.isdir():
                name = ""  # GNU tar's root directory entry.
            parts = name.split("/") if name else []
            if (not (member.type in (tarfile.REGTYPE, tarfile.AREGTYPE) or member.isdir())
                    or (not name and not member.isdir())
                    or any(not part or part.startswith(".") or "\\" in part for part in parts)
                    or any(ord(char) < 32 or ord(char) == 127 or 0xD800 <= ord(char) <= 0xDFFF for char in name)
                    or name in entries):
                raise ValueError(f"Unsafe or duplicate Pages tar member: {member.name!r}")
            if name.lower() == "cname" or re.fullmatch(r"indexnow-[^/]+\.txt", name, re.IGNORECASE):
                raise ValueError(f"Legacy root file is not permitted in Pages tar: {name}")
            if parts and parts[0].split(".", 1)[0] in LOCALES:
                raise ValueError(f"Locale-prefixed routes are not permitted: {name}")
            entries[name] = member
        end = archive.offset
        for name in entries:
            parent = name.rpartition("/")[0]
            while parent:
                if parent in entries and not entries[parent].isdir():
                    raise ValueError(f"Pages tar member has a file as a parent: {name}")
                parent = parent.rpartition("/")[0]
        files = {name for name, member in entries.items() if member.isreg() and member.size}
        charts = sorted(name for name in files if re.fullmatch(r"charts/[0-9]+(?:\.html|/index\.html)", name))
        if not PAGES_FILES.issubset(files) or not files & {"charts.html", "charts/index.html"} or not charts:
            raise ValueError("Pages tar needs root index, 404, robots, sitemap, charts and a chart detail page")
        if locale is not None:
            lang = {"zh": "zh-CN", "zht": "zh-Hant"}.get(locale, locale)
            chart_path = charts[0].removesuffix("/index.html").removesuffix(".html")
            verify_page(archive, entries["index.html"], lang, origin)
            verify_page(archive, entries[charts[0]], lang, f"{origin}/{chart_path}")
    with file.open("rb") as stream:
        stream.seek(end)
        if size - end < 1024 or any(chunk.strip(b"\x00") for chunk in iter(lambda: stream.read(1 << 20), b"")):
            raise ValueError("Pages tar has a missing end marker or unexpected trailing data")


def artifact_name(release, target):
    return f"inote-pages-{release.run_attempt}-{locale_for_target(target)}"


def expected_manifest(release, target, origin):
    return {
        "version": 1, "source_repository": SOURCE, "source_sha": release.source_sha,
        "run_id": release.run_id, "run_attempt": release.run_attempt,
        "snapshot_sha256": release.snapshot_sha256, "target_repository": target,
        "locale": locale_for_target(target), "site_url": https_origin(origin),
    }


def write_manifest(directory, release, target, origin):
    file = directory / "artifact.tar"
    expected = expected_manifest(release, target, origin)
    inspect_pages_tar(file, expected["locale"], expected["site_url"])
    manifest = {**expected, "tar_sha256": sha256(file)}
    (directory / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def verify_bundle(directory, release, target, origin):
    files = {file.name: file for file in directory.iterdir()}
    if set(files) != {"manifest.json", "artifact.tar"} or not all(map(regular, files.values())):
        raise ValueError("Expected only regular manifest.json and artifact.tar files")
    if files["manifest.json"].stat().st_size > 16_384:
        raise ValueError("Pages manifest is too large")
    manifest = parse_json(files["manifest.json"].read_text(encoding="utf-8"))
    expected = expected_manifest(release, target, origin)
    if (not isinstance(manifest, dict) or set(manifest) != {*expected, "tar_sha256"}
            or any(manifest[key] != value for key, value in expected.items())):
        raise ValueError("Pages manifest does not match the requested release, target or site URL")
    tar = files["artifact.tar"]
    inspect_pages_tar(tar, expected["locale"], expected["site_url"])
    if manifest["tar_sha256"] != sha256(tar):
        raise ValueError("Pages tar digest does not match the manifest")
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    validate_urls = commands.add_parser("validate-urls")
    validate_urls.add_argument("--locale", choices=LOCALES)
    for command in ("pack-snapshot", "restore-snapshot"):
        sub = commands.add_parser(command)
        sub.add_argument("directory", type=Path)
        sub.add_argument("tar", type=Path)
        if command == "restore-snapshot":
            sub.add_argument("digest")
    for command in ("artifact-name", "verify-run", "write-manifest", "verify-bundle"):
        sub = commands.add_parser(command)
        if command == "verify-run":
            sub.add_argument("file", type=Path)
        else:
            sub.add_argument("target")
            if command != "artifact-name":
                sub.add_argument("directory", type=Path)
    args = parser.parse_args()
    if args.command == "validate-urls":
        urls = site_map(os.environ.get("NEXT_PUBLIC_INOTE_SITE_URLS", ""))
        print(urls[args.locale] if args.locale else json.dumps(urls, separators=(",", ":")))
    elif args.command == "pack-snapshot":
        print(pack_snapshot(args.directory, args.tar))
    elif args.command == "restore-snapshot":
        restore_snapshot(args.tar, args.digest, args.directory)
    else:
        release = Release(*(os.environ.get(key, "") for key in (
            "INOTE_SOURCE_SHA", "INOTE_SOURCE_RUN_ID", "INOTE_SOURCE_RUN_ATTEMPT", "INOTE_SNAPSHOT_SHA256",
        )))
        if args.command == "artifact-name":
            print(artifact_name(release, args.target))
        elif args.command == "verify-run":
            verify_run(parse_json(args.file.read_text(encoding="utf-8")), release)
        else:
            func = write_manifest if args.command == "write-manifest" else verify_bundle
            print(json.dumps(func(args.directory, release, args.target, os.environ.get("INOTE_SITE_URL", "")), indent=2))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, tarfile.TarError) as error:
        print(f"inote Pages: {error}", file=sys.stderr)
        sys.exit(1)
