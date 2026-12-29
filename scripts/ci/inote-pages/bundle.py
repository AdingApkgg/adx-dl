"""Validate and transfer one inote Pages export. Stdlib only; never extract a Pages tar."""

import argparse
import hashlib
import html
import http.client
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import time
from dataclasses import dataclass
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

LOCALES = ("zh", "zht", "ja", "en", "id", "vi", "ko", "ms", "fil")
SOURCE = "AdingApkgg/adx-dl"
WORKFLOW = ".github/workflows/build-inote-pages.yml"
TARGET_PREFIX = "AdingApkgg/inote-"
SNAPSHOT_FILES = ("index.json", "cover-palettes.json", "lxns-areas.json", "area-overrides.json", "saltmeta.json")
AREA_CACHE = ".lxns-areas-cache.json"
PAGES_FILES = {"index.html", "404.html", "robots.txt", "sitemap.xml"}
PAGES_LIMIT = 10_000_000_000
INDEXNOW_KEY = "b736ff0ebfd4421d37c455504f5d1178"
INDEXNOW_LIMIT = 10_000
LIVE_TAG = "inote-live"
AUTO_EVENTS = ("workflow_dispatch", "schedule")
KEY_FILE = f"indexnow-{INDEXNOW_KEY}.txt"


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


def verify_run(run, release, *, events=("workflow_dispatch",), head_sha=None):
    if isinstance(events, str) or not isinstance(events, (tuple, list)) or not events or any(
            event not in AUTO_EVENTS for event in events):
        raise ValueError("Expected only manual or scheduled source build events")
    head = release.source_sha if head_sha is None else head_sha
    if not isinstance(head, str) or not re.fullmatch(r"[0-9a-f]{40}", head):
        raise ValueError("Expected a full lowercase source commit SHA")
    expected = {
        "id": int(release.run_id), "run_attempt": int(release.run_attempt),
        "head_sha": head, "status": "completed", "conclusion": "success",
        "path": WORKFLOW, "head_branch": "main",
    }
    if (not isinstance(run, dict) or run.get("event") not in events
            or any(run.get(key) != value for key, value in expected.items())):
        raise ValueError("Source run is not the specified successful main build attempt")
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


def inspect_pages_tar(file, locale=None, origin=None, *, indexnow_key=None):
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
            if name.lower() == "cname":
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
        key_files = sorted(name for name in entries if re.fullmatch(r"indexnow-[^/]+\.txt", name, re.IGNORECASE))
        if not key_files and indexnow_key:
            raise ValueError("IndexNow submission needs the site key file in Pages tar")
        for name in key_files:
            # Only the public key file may sit at the site root; nothing else is a site file.
            if name != KEY_FILE:
                raise ValueError(f"Unexpected IndexNow key file in Pages tar: {name}")
            source = archive.extractfile(entries[name])
            if source is None:
                raise ValueError(f"Unreadable IndexNow key file in Pages tar: {name}")
            with source as stream:
                body = stream.read()
            if body not in (INDEXNOW_KEY.encode(), (INDEXNOW_KEY + "\n").encode()):
                raise ValueError(f"IndexNow key file content does not match the public key: {name}")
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


def validate_indexnow(payload, origin):
    valid = (
        isinstance(payload, dict) and set(payload) == {"host", "key", "keyLocation", "urlList"}
        and payload["key"] == INDEXNOW_KEY and payload["host"] == urlsplit(origin).netloc
        and payload["keyLocation"] == f"{origin}/{KEY_FILE}"
        and isinstance(payload["urlList"], list) and 1 <= len(payload["urlList"]) <= INDEXNOW_LIMIT
        and all(isinstance(url, str) and re.fullmatch(re.escape(origin) + r"/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*", url)
                for url in payload["urlList"])
    )
    if not valid:
        raise ValueError("IndexNow payload does not belong to this site or the public key file")
    return payload


def load_indexnow(directory, origin):
    file = directory / "indexnow.json"
    if not file.exists():
        return None
    if not regular(file) or file.stat().st_size > 4 << 20:
        raise ValueError("Expected a regular, small indexnow.json file")
    return validate_indexnow(parse_json(file.read_text(encoding="utf-8")), origin)


def write_manifest(directory, release, target, origin):
    file = directory / "artifact.tar"
    expected = expected_manifest(release, target, origin)
    submission = load_indexnow(directory, expected["site_url"])
    inspect_pages_tar(file, expected["locale"], expected["site_url"],
                      indexnow_key=submission["key"] if submission else None)
    manifest = {**expected, "tar_sha256": sha256(file)}
    (directory / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def verify_bundle(directory, release, target, origin):
    files = {file.name: file for file in directory.iterdir()}
    if (not {"manifest.json", "artifact.tar"} <= set(files)
            or set(files) - {"manifest.json", "artifact.tar", "indexnow.json"}
            or not all(map(regular, files.values()))):
        raise ValueError("Expected only regular manifest.json, artifact.tar and optional indexnow.json files")
    if files["manifest.json"].stat().st_size > 16_384:
        raise ValueError("Pages manifest is too large")
    manifest = parse_json(files["manifest.json"].read_text(encoding="utf-8"))
    expected = expected_manifest(release, target, origin)
    if (not isinstance(manifest, dict) or set(manifest) != {*expected, "tar_sha256"}
            or any(manifest[key] != value for key, value in expected.items())):
        raise ValueError("Pages manifest does not match the requested release, target or site URL")
    tar = files["artifact.tar"]
    submission = load_indexnow(directory, expected["site_url"])
    inspect_pages_tar(tar, expected["locale"], expected["site_url"],
                      indexnow_key=submission["key"] if submission else None)
    if manifest["tar_sha256"] != sha256(tar):
        raise ValueError("Pages tar digest does not match the manifest")
    return manifest


def sitemap_locs(file):
    locs = []
    for loc in re.findall(r"<loc>([^<]+)</loc>", file.read_text(encoding="utf-8")):
        loc = html.unescape(loc).strip()
        if loc and loc not in locs:
            locs.append(loc)
    return locs


def write_indexnow(site_root, directory, origin):
    """Announce exactly the URLs the exported sitemap lists for this site."""
    origin = https_origin(origin)
    key_file = site_root / KEY_FILE
    if (not key_file.exists() or not regular(key_file) or key_file.stat().st_size > 4096
            or key_file.read_text(encoding="ascii").strip() != INDEXNOW_KEY):
        raise ValueError("IndexNow submission needs the site key file in the export")
    urls = []
    for shard in sitemap_locs(site_root / "sitemap.xml"):
        parsed = urlsplit(shard)
        if (f"https://{parsed.netloc}" != origin or not re.fullmatch(r"/sitemap/[A-Za-z0-9_-]+\.xml", parsed.path)):
            raise ValueError(f"Sitemap shard does not belong to the site: {shard}")
        urls.extend(sitemap_locs(site_root / parsed.path.lstrip("/")))
    payload = {"host": urlsplit(origin).netloc, "key": INDEXNOW_KEY,
               "keyLocation": f"{origin}/{KEY_FILE}", "urlList": list(dict.fromkeys(urls))}
    validate_indexnow(payload, origin)
    (directory / "indexnow.json").write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return len(payload["urlList"])


def previous_publication(directory):
    """{source_sha, urls} of what the site published last, or None when unusable."""
    if directory is None:
        return None
    try:
        identity = published_identity(directory / "source.json")
        if identity is None or not isinstance(identity.get("source_sha"), str):
            return None
        with open(directory / "indexnow.json", encoding="utf-8") as handle:
            urls = json.load(handle)["urlList"]
    except (OSError, ValueError, KeyError, TypeError):
        return None  # Never narrow a submission because a record is unreadable.
    return {"source_sha": identity["source_sha"], "urls": set(urls)} if isinstance(urls, list) else None


def submit_indexnow(directory, origin, endpoint, previous=None):
    """POST the publication's URL list; another build of the same code only announces
    the URLs that appeared since the previous publication (None when there are none)."""
    origin = https_origin(origin)
    payload = load_indexnow(directory, origin)
    if payload is None:
        raise ValueError("Bundle has no IndexNow submission")
    before = previous_publication(previous)
    identity = published_identity(directory / "source.json") or {}
    if before and before["source_sha"] == identity.get("source_sha"):
        fresh = [url for url in payload["urlList"] if url not in before["urls"]]
        if not fresh:
            return None
        payload = {**payload, "urlList": fresh}
    # The key file that IndexNow fetches must ship with this exact export; the prepare
    # job already proved that for the tar it uploaded, which the deploy job cannot see.
    if (directory / "artifact.tar").exists():
        inspect_pages_tar(directory / "artifact.tar", indexnow_key=payload["key"])
    target = urlsplit(endpoint)
    if target.scheme not in ("https", "http") or not target.hostname:
        raise ValueError("Expected an http(s) IndexNow endpoint")
    connect = http.client.HTTPSConnection if target.scheme == "https" else http.client.HTTPConnection
    connection = connect(target.hostname, target.port, timeout=60)
    connection.request("POST", target.path or "/", body=json.dumps(payload).encode("utf-8"),
                       headers={"Content-Type": "application/json; charset=utf-8"})
    response = connection.getresponse()
    status, body = response.status, response.read(65_536).decode("utf-8", "replace")
    connection.close()
    if not 200 <= status < 300:
        raise ValueError(f"IndexNow rejected the submission: HTTP {status} {body.strip()[:300]}")
    return status, body


def gh(*args):
    result = subprocess.run(["gh", *args], capture_output=True, text=True, check=False)
    if result.returncode != 0:
        raise ValueError(f"gh {args[0]} failed: {result.stderr.strip()[:400]}")
    return result.stdout


def live_commit(gh=gh):
    url = f"repos/{SOURCE}/git/ref/tags/{LIVE_TAG}"
    for _ in range(2):
        ref = parse_json(gh("api", url))
        obj = ref.get("object") if isinstance(ref, dict) else {}
        if not isinstance(obj, dict):
            obj = {}
        sha = obj.get("sha")
        if not (isinstance(sha, str) and re.fullmatch(r"[0-9a-f]{40}", sha)):
            raise ValueError(f"Expected the {LIVE_TAG} tag to point at a commit")
        if obj.get("type") == "commit":
            return sha
        url = f"repos/{SOURCE}/git/tags/{sha}"
    raise ValueError(f"Expected the {LIVE_TAG} tag to point at a commit")


def build_identity(directory):
    identity = parse_json((directory / "source.json").read_text(encoding="utf-8"))
    fields = {"source_sha", "run_id", "run_attempt", "event", "snapshot_sha256"}
    if (not isinstance(identity, dict) or set(identity) != fields
            or not all(isinstance(identity[field], str) for field in fields)):
        raise ValueError("Unexpected source build identity fields")
    tar = directory / "catalog.tar"
    if not regular(tar):
        raise ValueError("Expected a regular catalog snapshot tar")
    release = Release(identity["source_sha"], identity["run_id"], identity["run_attempt"],
                      identity["snapshot_sha256"])
    if sha256(tar) != release.snapshot_sha256:
        raise ValueError("Catalog snapshot digest does not match the build identity")
    return {
        "source_sha": release.source_sha, "run_id": release.run_id,
        "run_attempt": release.run_attempt, "snapshot_sha256": release.snapshot_sha256,
    }


def published_identity(path):
    """The build a site published last, read from its own build-identity artifact."""
    if path is None:
        return None
    try:
        with open(path, encoding="utf-8") as handle:
            if os.fstat(handle.fileno()).st_size > 4096:
                return None
            record = json.load(handle)
    except (OSError, ValueError):
        return None  # No usable record: never block a deployment on it.
    return record if isinstance(record, dict) else None


def auto_source(live_sha, *, within_minutes=180, wait_minutes=0, poll=60, published=None,
                now=time.time, sleep=time.sleep, gh=gh):
    """Find the newest usable build of the released commit; wait for a running daily build."""
    if not isinstance(live_sha, str) or not re.fullmatch(r"[0-9a-f]{40}", live_sha):
        raise ValueError("Expected a full lowercase source commit SHA")
    deadline = now() + wait_minutes * 60
    published = published_identity(published)
    while True:
        not_before = now() - within_minutes * 60
        # The runs API takes the workflow file name or id, never its path.
        name = WORKFLOW.rsplit("/", 1)[-1]
        listing = parse_json(gh("api", f"repos/{SOURCE}/actions/workflows/{name}/runs?branch=main&per_page=30"))
        runs = listing.get("workflow_runs") if isinstance(listing, dict) else None
        if not isinstance(runs, list):
            raise ValueError("Expected a list of source workflow runs")
        usable, running = [], False
        for run in runs:
            repo = run.get("repository") if isinstance(run, dict) else None
            created = run.get("created_at") if isinstance(run, dict) else None
            if (not isinstance(run, dict) or run.get("path") != WORKFLOW or run.get("head_branch") != "main"
                    or run.get("event") not in AUTO_EVENTS or run.get("run_attempt") != 1
                    or run.get("status") not in ("completed", "in_progress", "queued")
                    or not isinstance(repo, dict) or repo.get("full_name") != SOURCE):
                continue
            try:
                created = (datetime.fromisoformat(created.replace("Z", "+00:00")).timestamp()
                           if isinstance(created, str) else None)
            except ValueError:
                created = None
            if created is None or created < not_before:
                continue
            if run["status"] == "completed":
                if run.get("conclusion") == "success":
                    usable.append(run)
            else:
                running = True
        usable.sort(key=lambda run: run["id"], reverse=True)
        for run in usable:
            if published and str(published.get("run_id")) == str(run["id"]):
                continue  # This site published that build already.
            with tempfile.TemporaryDirectory() as directory:
                gh("run", "download", str(run["id"]), "-n", "inote-catalog-1", "-R", SOURCE, "-D", directory)
                identity = build_identity(Path(directory))
            if identity["source_sha"] != live_sha:
                continue  # A build of unreleased code is never deployed.
            verify_run(run, Release(identity["source_sha"], identity["run_id"], identity["run_attempt"],
                                    identity["snapshot_sha256"]),
                       events=AUTO_EVENTS, head_sha=run.get("head_sha"))
            return {**identity, "head_sha": run["head_sha"]}
        if not running or now() + poll > deadline:
            return None
        sleep(poll)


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
            sub.add_argument("--events", default="workflow_dispatch",
                             help="comma-separated workflow_dispatch and/or schedule events")
            sub.add_argument("--head-sha", default="")
        else:
            sub.add_argument("target")
            if command != "artifact-name":
                sub.add_argument("directory", type=Path)
    auto = commands.add_parser("auto-source")
    auto.add_argument("--live-sha", required=True, help="commit the inote-live tag points at")
    auto.add_argument("--within-minutes", type=int, default=180)
    auto.add_argument("--wait-minutes", type=int, default=0)
    auto.add_argument("--poll-seconds", type=int, default=60)
    auto.add_argument("--published", type=Path,
                      help="source.json of the build this site published last")
    commands.add_parser("live-commit")
    submit = commands.add_parser("submit-indexnow")
    submit.add_argument("directory", type=Path)
    submit.add_argument("--previous", type=Path,
                        help="publication record of the build this site published last")
    announce = commands.add_parser("write-indexnow")
    announce.add_argument("site_root", type=Path)
    announce.add_argument("directory", type=Path)
    args = parser.parse_args()
    if args.command == "validate-urls":
        urls = site_map(os.environ.get("NEXT_PUBLIC_INOTE_SITE_URLS", ""))
        print(urls[args.locale] if args.locale else json.dumps(urls, separators=(",", ":")))
    elif args.command == "pack-snapshot":
        print(pack_snapshot(args.directory, args.tar))
    elif args.command == "restore-snapshot":
        restore_snapshot(args.tar, args.digest, args.directory)
    elif args.command == "live-commit":
        print(live_commit())
    elif args.command == "auto-source":
        identity = auto_source(args.live_sha, within_minutes=args.within_minutes,
                               wait_minutes=args.wait_minutes, poll=args.poll_seconds,
                               published=args.published)
        if identity is None:
            print(f"inote Pages: no {LIVE_TAG} build to deploy", file=sys.stderr)
            sys.exit(3)
        print(json.dumps(identity, indent=2))
    elif args.command == "submit-indexnow":
        result = submit_indexnow(
            args.directory, os.environ.get("INOTE_SITE_URL", ""),
            os.environ.get("INOTE_INDEXNOW_ENDPOINT", "https://api.indexnow.org/indexnow"),
            previous=args.previous)
        if result is None:
            print("No URL appeared since the last publication; nothing to announce.")
        else:
            print(json.dumps({"status": result[0], "response": result[1][:400]}, indent=2))
    elif args.command == "write-indexnow":
        count = write_indexnow(args.site_root, args.directory, os.environ.get("INOTE_SITE_URL", ""))
        print(f"IndexNow submission lists {count} URLs")
    else:
        release = Release(*(os.environ.get(key, "") for key in (
            "INOTE_SOURCE_SHA", "INOTE_SOURCE_RUN_ID", "INOTE_SOURCE_RUN_ATTEMPT", "INOTE_SNAPSHOT_SHA256",
        )))
        if args.command == "artifact-name":
            print(artifact_name(release, args.target))
        elif args.command == "verify-run":
            events = tuple(args.events.split(",")) if args.events else ()
            verify_run(parse_json(args.file.read_text(encoding="utf-8")), release,
                       events=events, head_sha=args.head_sha or None)
        else:
            func = write_manifest if args.command == "write-manifest" else verify_bundle
            print(json.dumps(func(args.directory, release, args.target, os.environ.get("INOTE_SITE_URL", "")), indent=2))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, tarfile.TarError) as error:
        print(f"inote Pages: {error}", file=sys.stderr)
        sys.exit(1)
