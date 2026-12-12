import io
import json
import tarfile
import tempfile
import unittest
from pathlib import Path

import bundle


class BundleTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.release = bundle.Release("a" * 40, "123", "1", "b" * 64)
        self.target = "AdingApkgg/inote-zht"
        self.origin = "https://zht.example.test"
        self.archive = self.root / "artifact.tar"

    def make_tar(self, bad=None, *, omit=None, redirect=False, extra=None):
        with tarfile.open(self.archive, "w") as archive:
            root = tarfile.TarInfo(".")
            root.type = tarfile.DIRTYPE
            archive.addfile(root)
            members = [(name, None) for name in (
                "index.html", "404.html", "robots.txt", "sitemap.xml", "charts.html", "charts/123.html")]
            for name, body in members:
                if name == omit:
                    continue
                member = tarfile.TarInfo(f"./{name}")
                path = "/charts/123" if name == "charts/123.html" else "/"
                redirect_tag = '<meta http-equiv="refresh" content="0; url=/zht">' if redirect else ""
                body = (f'<html lang="zh-Hant"><link rel="canonical" href="{self.origin}{path}">'
                        f'{redirect_tag}</html>').encode()
                member.size = len(body)
                archive.addfile(member, io.BytesIO(body))
            for name, body in (extra or {}).items():
                member = tarfile.TarInfo(f"./{name}")
                member.size = len(body)
                archive.addfile(member, io.BytesIO(body))
            if bad:
                archive.addfile(bad)

    def test_site_map_is_an_exact_set_of_distinct_https_origins(self):
        urls = {locale: f"https://{locale}.example.test" for locale in bundle.LOCALES}
        self.assertEqual(bundle.site_map(json.dumps(urls)), urls)
        for mutation in (
            {}, {**urls, "extra": self.origin}, {**urls, "zh": self.origin + "/"},
            *({**urls, "zht": value} for value in (
                "http://zht.example.test", self.origin + "/catalog", self.origin + "#",
                self.origin + "?", "https://user@zht.example.test", self.origin + "\\x",
                "https://.example.test", " https://zht.example.test",
            )),
        ):
            with self.subTest(mutation=mutation), self.assertRaises(ValueError):
                bundle.site_map(json.dumps(mutation))
        with self.assertRaises(ValueError):
            bundle.site_map(json.dumps(urls)[:-1] + ',"zht":"https://other.example.test"}')

    def test_snapshot_round_trips_hidden_area_file_and_rejects_wrong_digest(self):
        inputs, output = self.root / "inputs", self.root / "output"
        inputs.mkdir()
        output.mkdir()
        for name in (*bundle.SNAPSHOT_FILES, bundle.AREA_CACHE):
            (inputs / name).write_text(name, encoding="utf-8")
        digest = bundle.pack_snapshot(inputs, self.archive)
        with self.assertRaises(ValueError):
            bundle.restore_snapshot(self.archive, "0" * 64, output)
        self.assertEqual(list(output.iterdir()), [])
        bundle.restore_snapshot(self.archive, digest, output)
        self.assertEqual({p.name: p.read_bytes() for p in inputs.iterdir()},
                         {p.name: p.read_bytes() for p in output.iterdir()})
        (inputs / bundle.AREA_CACHE).unlink()
        bundle.restore_snapshot(self.archive, bundle.pack_snapshot(inputs, self.archive), output)
        self.assertFalse((output / bundle.AREA_CACHE).exists())

    def test_snapshot_rejects_link_even_if_archive_matches_digest(self):
        with tarfile.open(self.archive, "w") as tar:
            member = tarfile.TarInfo(bundle.SNAPSHOT_FILES[0])
            member.type = tarfile.SYMTYPE
            member.linkname = "/etc/passwd"
            tar.addfile(member)
        with self.assertRaises(ValueError):
            bundle.restore_snapshot(self.archive, bundle.sha256(self.archive), self.root)

    def test_build_run_must_be_completed_successful_manual_main_at_exact_identity(self):
        run = {
            "id": 123, "run_attempt": 1, "head_sha": "a" * 40,
            "status": "completed", "conclusion": "success", "event": "workflow_dispatch",
            "path": ".github/workflows/build-inote-pages.yml", "head_branch": "main",
            "repository": {"full_name": "AdingApkgg/adx-dl"},
        }
        bundle.verify_run(run, self.release)
        for key, value in (
            ("id", 124), ("run_attempt", 2), ("head_sha", "e" * 40),
            ("status", "in_progress"), ("conclusion", "failure"), ("event", "push"),
            ("path", ".github/workflows/deploy-gh-pages.yml"), ("head_branch", "test"),
            ("repository", {"full_name": "other/adx-dl"}),
        ):
            with self.subTest(key=key), self.assertRaises(ValueError):
                bundle.verify_run({**run, key: value}, self.release)
        for identity in (("a" * 7, "123", "1", "b" * 64),
                         ("a" * 40, "123/", "1", "b" * 64),
                         ("a" * 40, "123", "2", "b" * 64),
                         ("a" * 40, "123", "1", "b" * 7)):
            with self.subTest(identity=identity), self.assertRaises(ValueError):
                bundle.Release(*identity)

    def test_manifest_binds_site_target_source_snapshot_and_tar(self):
        self.make_tar()
        manifest = bundle.write_manifest(self.root, self.release, self.target, self.origin)
        self.assertEqual(bundle.artifact_name(self.release, self.target), "inote-pages-1-zht")
        with self.assertRaises(ValueError):
            bundle.artifact_name(self.release, "elsewhere/inote-zht")
        bundle.verify_bundle(self.root, self.release, self.target, self.origin)
        for key, value in (
            ("source_sha", "e" * 40), ("run_id", "124"), ("run_attempt", "2"),
            ("locale", "zh"), ("target_repository", "AdingApkgg/inote-zh"),
            ("site_url", "https://other.example.test"), ("snapshot_sha256", "e" * 64),
            ("tar_sha256", "e" * 64),
        ):
            with self.subTest(key=key), self.assertRaises(ValueError):
                (self.root / "manifest.json").write_text(json.dumps({**manifest, key: value}))
                bundle.verify_bundle(self.root, self.release, self.target, self.origin)
        (self.root / "manifest.json").write_text(json.dumps(manifest))
        with self.archive.open("ab") as stream:
            stream.write(b"unexpected")
        with self.assertRaises(ValueError):
            bundle.verify_bundle(self.root, self.release, self.target, self.origin)

    def test_tar_checks_members_before_deploy(self):
        for name, kind in (
            ("../escape", tarfile.REGTYPE), ("/absolute", tarfile.REGTYPE),
            ("assets/../../escape", tarfile.REGTYPE), ("assets\\escape", tarfile.REGTYPE),
            ("./link", tarfile.SYMTYPE), ("./hardlink", tarfile.LNKTYPE),
            ("./pipe", tarfile.FIFOTYPE), ("./CNAME", tarfile.REGTYPE),
            ("./indexnow-deadbeef.txt", tarfile.REGTYPE), ("./.git/config", tarfile.REGTYPE),
            ("index.html", tarfile.REGTYPE), ("./index.html/child", tarfile.REGTYPE),
            ("./en/charts/123.html", tarfile.REGTYPE), ("./zht.html", tarfile.REGTYPE),
            ("./zh.segments", tarfile.DIRTYPE),
        ):
            with self.subTest(name=name, kind=kind):
                member = tarfile.TarInfo(name)
                member.type = kind
                member.linkname = "./index.html"
                self.make_tar(member)
                with self.assertRaises(ValueError):
                    bundle.inspect_pages_tar(self.archive)
        self.make_tar()
        with self.archive.open("ab") as stream:
            stream.write(b"unexpected")
        with self.assertRaises(ValueError):
            bundle.inspect_pages_tar(self.archive)
        self.archive.write_bytes(bytes(10240))
        with self.assertRaises(ValueError):
            bundle.inspect_pages_tar(self.archive)

    def test_bundle_smoke_requires_root_pages_for_the_correct_locale_and_origin(self):
        self.make_tar()
        with self.assertRaisesRegex(ValueError, "lang"):
            bundle.write_manifest(self.root, self.release, "AdingApkgg/inote-zh", self.origin)
        with self.assertRaisesRegex(ValueError, "canonical"):
            bundle.write_manifest(self.root, self.release, self.target, "https://other.example.test")
        self.make_tar(redirect=True)
        with self.assertRaisesRegex(ValueError, "real page"):
            bundle.write_manifest(self.root, self.release, self.target, self.origin)
        self.make_tar(omit="charts/123.html")
        with self.assertRaisesRegex(ValueError, "a chart detail page"):
            bundle.write_manifest(self.root, self.release, self.target, self.origin)

    def test_bundle_rejects_extra_files(self):
        self.make_tar()
        bundle.write_manifest(self.root, self.release, self.target, self.origin)
        (self.root / "unexpected").touch()
        with self.assertRaises(ValueError):
            bundle.verify_bundle(self.root, self.release, self.target, self.origin)

    def test_daily_runs_need_the_exact_build_as_much_as_manual_runs(self):
        run = {
            "id": 123, "run_attempt": 1, "head_sha": "e" * 40,
            "status": "completed", "conclusion": "success", "event": "schedule",
            "path": ".github/workflows/build-inote-pages.yml", "head_branch": "main",
            "repository": {"full_name": "AdingApkgg/adx-dl"},
        }
        events = ("workflow_dispatch", "schedule")
        with self.assertRaises(ValueError):
            bundle.verify_run(run, self.release)
        bundle.verify_run(run, self.release, events=events, head_sha="e" * 40)
        for key, value in (
            ("id", 124), ("run_attempt", 2), ("head_sha", "f" * 40),
            ("status", "in_progress"), ("conclusion", "failure"), ("event", "push"),
            ("path", ".github/workflows/deploy-gh-pages.yml"), ("head_branch", "dev"),
            ("repository", {"full_name": "other/adx-dl"}),
        ):
            with self.subTest(key=key), self.assertRaises(ValueError):
                bundle.verify_run({**run, key: value}, self.release, events=events, head_sha="e" * 40)
        for options in (
            {"events": ("push", "schedule")}, {"events": ()}, {"events": "schedule"},
            {"events": ("schedule",), "head_sha": "e" * 7},
        ):
            with self.subTest(options=options), self.assertRaises(ValueError):
                bundle.verify_run(run, self.release, **options)

    def test_tar_ships_only_the_public_indexnow_key_file(self):
        key = bundle.INDEXNOW_KEY
        self.make_tar()
        bundle.inspect_pages_tar(self.archive)  # A bundle built before daily publishing.
        with self.assertRaisesRegex(ValueError, "[Kk]ey"):
            bundle.inspect_pages_tar(self.archive, indexnow_key=key)
        for name, body, error in (
            (f"indexnow-{key}.txt", key, None),
            (f"indexnow-{key}.txt", key + "\n", None),
            (f"indexnow-{key}.txt", "deadbeef", "content"),
            (f"indexnow-{key}.txt", "", "content"),
            ("indexnow-deadbeef.txt", key, "key file"),
            ("INDEXNOW-DEADBEEF.TXT", key, "key file"),
        ):
            with self.subTest(name=name, body=body):
                self.make_tar(extra={name: body.encode()})
                if error:
                    with self.assertRaisesRegex(ValueError, error):
                        bundle.inspect_pages_tar(self.archive, indexnow_key=key)
                else:
                    bundle.inspect_pages_tar(self.archive, indexnow_key=key)
        self.make_tar(extra={f"charts/indexnow-{key}.txt": key.encode()})
        bundle.inspect_pages_tar(self.archive)  # Only root key files are the site's.

    def indexnow_payload(self, **changes):
        key = bundle.INDEXNOW_KEY
        payload = {
            "host": "zht.example.test", "key": key,
            "keyLocation": f"{self.origin}/indexnow-{key}.txt",
            "urlList": [f"{self.origin}/", f"{self.origin}/charts/123"],
        }
        return {**payload, **changes}

    def write_payload(self, payload):
        (self.root / "indexnow.json").write_text(json.dumps(payload), encoding="utf-8")

    def test_indexnow_submission_is_bound_to_the_site_and_the_key_file(self):
        key = bundle.INDEXNOW_KEY
        self.make_tar(extra={f"indexnow-{key}.txt": key.encode()})
        bundle.write_manifest(self.root, self.release, self.target, self.origin)
        bundle.verify_bundle(self.root, self.release, self.target, self.origin)
        self.write_payload(self.indexnow_payload())
        bundle.verify_bundle(self.root, self.release, self.target, self.origin)
        for changes in (
            {"host": "other.example.test"}, {"key": "deadbeef"}, {"key": ""},
            {"keyLocation": f"{self.origin}/indexnow-deadbeef.txt"},
            {"keyLocation": f"https://other.example.test/indexnow-{key}.txt"},
            {"urlList": []}, {"urlList": "https://zht.example.test/"},
            {"urlList": ["https://other.example.test/"]}, {"urlList": ["http://zht.example.test/"]},
            {"urlList": ["https://zht.example.test/?x=1"]}, {"urlList": ["https://zht.example.test/ a"]},
            {"urlList": [f"{self.origin}/"] * 10001}, {"extra": 1},
        ):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                self.write_payload(self.indexnow_payload(**changes))
                bundle.verify_bundle(self.root, self.release, self.target, self.origin)
                bundle.write_manifest(self.root, self.release, self.target, self.origin)
        self.write_payload(self.indexnow_payload())
        self.make_tar()  # The key file vanished, so there is nothing to verify the payload against.
        with self.assertRaisesRegex(ValueError, "[Kk]ey"):
            bundle.write_manifest(self.root, self.release, self.target, self.origin)
        with self.assertRaisesRegex(ValueError, "[Kk]ey"):
            bundle.verify_bundle(self.root, self.release, self.target, self.origin)

    def test_write_indexnow_lists_what_the_export_actually_publishes(self):
        key = bundle.INDEXNOW_KEY
        site, bundler, origin = self.root / "site", self.root / "bundle", self.origin
        (site / "sitemap").mkdir(parents=True)
        self.make_tar(extra={f"indexnow-{key}.txt": key.encode()})
        bundler.mkdir()
        self.archive.rename(bundler / "artifact.tar")
        self.archive = bundler / "artifact.tar"
        (site / "sitemap.xml").write_text(
            "<sitemapindex><sitemap><loc>https://zht.example.test/sitemap/0.xml</loc></sitemap>"
            "<sitemap><loc>https://zht.example.test/sitemap/1.xml</loc></sitemap></sitemapindex>",
            encoding="utf-8")
        (site / "sitemap" / "0.xml").write_text(
            "<urlset><url><loc>https://zht.example.test/</loc></url>"
            "<url><loc>https://zht.example.test/charts/123</loc></url></urlset>", encoding="utf-8")
        (site / "sitemap" / "1.xml").write_text(
            "<urlset><url><loc>https://zht.example.test/preview/123</loc></url>"
            "<url><loc>https://zht.example.test/charts/123</loc></url></urlset>", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "[Kk]ey"):
            bundle.write_indexnow(site, bundler, origin)  # The export lost its key file.
        (site / f"indexnow-{key}.txt").write_text(key + "\n", encoding="utf-8")
        self.assertEqual(bundle.write_indexnow(site, bundler, origin), 3)
        payload = json.loads((bundler / "indexnow.json").read_text(encoding="utf-8"))
        self.assertEqual(payload, {
            "host": "zht.example.test", "key": key, "keyLocation": f"{origin}/indexnow-{key}.txt",
            "urlList": [f"{origin}/", f"{origin}/charts/123", f"{origin}/preview/123"],
        })
        bundle.write_manifest(bundler, self.release, self.target, origin)
        bundle.verify_bundle(bundler, self.release, self.target, origin)
        (site / "sitemap" / "1.xml").write_text(
            "<urlset><url><loc>https://other.example.test/</loc></url></urlset>", encoding="utf-8")
        with self.assertRaises(ValueError):  # Another site's URL must never be announced here.
            bundle.write_indexnow(site, bundler, origin)
        (site / "sitemap.xml").write_text(
            "<sitemapindex><sitemap><loc>https://zht.example.test/sitemap/missing.xml</loc></sitemap>"
            "</sitemapindex>", encoding="utf-8")
        with self.assertRaises(OSError):
            bundle.write_indexnow(site, bundler, origin)

    def test_submit_indexnow_posts_the_payload_and_surfaces_rejection(self):
        import threading
        from http.server import BaseHTTPRequestHandler, HTTPServer

        received = []
        answer = {"status": 200}

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
                received.append((self.path, self.headers.get("Content-Type"), json.loads(body)))
                self.send_response(answer["status"])
                self.send_header("Content-Length", "0")
                self.end_headers()

            def log_message(self, format, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        endpoint = f"http://127.0.0.1:{server.server_port}/indexnow"
        key = bundle.INDEXNOW_KEY
        self.make_tar(extra={f"indexnow-{key}.txt": key.encode()})
        bundle.write_manifest(self.root, self.release, self.target, self.origin)
        self.write_payload(self.indexnow_payload())
        self.assertEqual(bundle.submit_indexnow(self.root, self.origin, endpoint), (200, ""))
        self.assertEqual(received, [
            ("/indexnow", "application/json; charset=utf-8", self.indexnow_payload()),
        ])
        answer["status"] = 403
        with self.assertRaisesRegex(ValueError, "403"):
            bundle.submit_indexnow(self.root, self.origin, endpoint)
        received.clear()
        with self.assertRaises(ValueError):  # Another site must never receive this list.
            bundle.submit_indexnow(self.root, "https://other.example.test", endpoint)
        self.assertEqual(received, [])

    def test_indexnow_announces_only_new_urls_for_another_daily_build(self):
        import threading
        from http.server import BaseHTTPRequestHandler, HTTPServer

        received = []

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
                received.append(json.loads(body)["urlList"])
                self.send_response(200)
                self.send_header("Content-Length", "0")
                self.end_headers()

            def log_message(self, format, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        endpoint = f"http://127.0.0.1:{server.server_port}/indexnow"
        key = bundle.INDEXNOW_KEY
        self.make_tar(extra={f"indexnow-{key}.txt": key.encode()})
        bundle.write_manifest(self.root, self.release, self.target, self.origin)
        (self.root / "source.json").write_text(
            json.dumps({"source_sha": self.release.source_sha}))
        payload = self.indexnow_payload()
        self.write_payload(payload)
        previous = self.root / "previous"
        previous.mkdir()

        def published(sha, url_list):
            (previous / "source.json").write_text(json.dumps({"source_sha": sha}))
            (previous / "indexnow.json").write_text(
                json.dumps({**payload, "urlList": url_list}))

        # Same released code, newer catalog: only the URLs that appeared are news.
        published(self.release.source_sha, payload["urlList"][:-1])
        self.assertEqual(bundle.submit_indexnow(
            self.root, self.origin, endpoint, previous=previous), (200, ""))
        self.assertEqual(received, [[f"{self.origin}/charts/123"]])
        received.clear()
        published(self.release.source_sha, payload["urlList"])
        self.assertIsNone(bundle.submit_indexnow(
            self.root, self.origin, endpoint, previous=previous))
        self.assertEqual(received, [])
        # New released code: every page may have changed, so the whole list goes.
        published("c" * 40, payload["urlList"][:-1])
        bundle.submit_indexnow(self.root, self.origin, endpoint, previous=previous)
        self.assertEqual(received, [payload["urlList"]])
        received.clear()
        # An unreadable record never narrows the submission.
        (previous / "indexnow.json").write_text("{")
        bundle.submit_indexnow(self.root, self.origin, endpoint, previous=previous)
        self.assertEqual(received, [payload["urlList"]])

    def test_live_commit_dereferences_annotated_tags(self):
        calls = []

        def gh(*args):
            calls.append(args)
            if args[1].endswith("/git/ref/tags/inote-live"):
                return json.dumps({"object": {"sha": "b" * 40, "type": "tag"}})
            return json.dumps({"object": {"sha": "a" * 40, "type": "commit"}})

        self.assertEqual(bundle.live_commit(gh=gh), "a" * 40)
        self.assertEqual(calls, [
            ("api", f"repos/{bundle.SOURCE}/git/ref/tags/inote-live"),
            ("api", f"repos/{bundle.SOURCE}/git/tags/{'b' * 40}"),
        ])
        self.assertEqual(bundle.live_commit(gh=lambda *args: json.dumps(
            {"object": {"sha": "c" * 40, "type": "commit"}})), "c" * 40)
        for answer in (
            {"object": {"sha": None}}, {"object": {"sha": "c" * 7}}, {},
        ):
            with self.subTest(answer=answer), self.assertRaises(ValueError):
                bundle.live_commit(gh=lambda *args, answer=answer: json.dumps(answer))

    def test_auto_source_picks_the_newest_live_build_and_waits_for_a_running_one(self):
        import os
        from datetime import UTC, datetime
        from unittest import mock

        fixtures = self.root / "fixtures"
        for run_id, source_sha in (("111", "a" * 40), ("222", "c" * 40), ("333", "a" * 40)):
            directory = fixtures / run_id
            directory.mkdir(parents=True)
            (directory / "catalog.tar").write_bytes(f"catalog-{run_id}".encode())
            (directory / "source.json").write_text(json.dumps({
                "source_sha": source_sha, "run_id": run_id, "run_attempt": "1",
                "event": "schedule",
                "snapshot_sha256": bundle.sha256(directory / "catalog.tar"),
            }), encoding="utf-8")

        def run(run_id, status, conclusion=None, **changes):
            return {
                "id": int(run_id), "run_attempt": 1, "head_sha": "e" * 40, "status": status,
                "conclusion": conclusion, "event": "schedule", "path": bundle.WORKFLOW,
                "head_branch": "main", "created_at": "2026-12-11T20:10:00Z",
                "repository": {"full_name": bundle.SOURCE}, **changes,
            }

        lists, bin_dir, counter = self.root / "lists", self.root / "bin", self.root / "counter"
        lists.mkdir()
        bin_dir.mkdir()
        stub = bin_dir / "gh"
        stub.write_text("""#!/bin/sh
set -eu
case "$1" in
  api)
    # GitHub's API takes the workflow file name or its id, never its path.
    expected="repos/AdingApkgg/adx-dl/actions/workflows/build-inote-pages.yml"
    if [ "$2" != "$expected/runs?branch=main&per_page=30" ]; then
      echo "unexpected gh api call: $2" >&2
      exit 2
    fi
    n="$(cat "$COUNTER" 2> /dev/null || echo 0)"
    echo $((n + 1)) > "$COUNTER"
    cat "$LISTS/$n.json"
    ;;
  run)
    id="$3"; dir=""; prev=""
    for arg in "$@"; do
      if [ "$prev" = "-D" ]; then dir="$arg"; fi
      prev="$arg"
    done
    mkdir -p "$dir"
    cp -R "$FIXTURES/$id/." "$dir/"
    ;;
  *)
    echo "unexpected gh call: $*" >&2
    exit 2
    ;;
esac
""")
        stub.chmod(0o755)
        clock = [datetime(2026, 12, 11, 20, 20, tzinfo=UTC).timestamp()]
        sleeps = []

        def sleep(seconds):
            sleeps.append(seconds)
            clock[0] += seconds

        def resolve(rounds, **options):
            for index, runs in enumerate(rounds):
                (lists / f"{index}.json").write_text(json.dumps({"workflow_runs": runs}))
            counter.unlink(missing_ok=True)
            sleeps.clear()
            live_sha = options.pop("live_sha", "a" * 40)
            with mock.patch.dict(os.environ, {
                "PATH": f"{bin_dir}:{os.environ['PATH']}", "COUNTER": str(counter),
                "LISTS": str(lists), "FIXTURES": str(fixtures),
            }):
                return bundle.auto_source(
                    live_sha, within_minutes=180,
                    wait_minutes=options.pop("wait_minutes", 100),
                    now=lambda: clock[0], sleep=sleep, **options)

        identity = {
            "source_sha": "a" * 40, "run_id": "333", "run_attempt": "1",
            "snapshot_sha256": bundle.sha256(fixtures / "333" / "catalog.tar"), "head_sha": "e" * 40,
        }
        # A newer build of unreleased code (222) is skipped; the running daily build (333) is awaited.
        self.assertEqual(resolve([
            [run("444", "completed", "failure"), run("333", "in_progress"),
             run("222", "completed", "success")],
            [run("444", "completed", "failure"), run("333", "completed", "success"),
             run("222", "completed", "success")],
        ]), identity)
        self.assertEqual(sleeps, [60])
        # Nothing usable and nothing running: give up without sleeping.
        self.assertIsNone(resolve([[run("444", "completed", "failure"),
                                   run("222", "completed", "success")]]))
        self.assertEqual(sleeps, [])
        # Expired, replayed, foreign and off-branch runs never qualify.
        self.assertIsNone(resolve([[
            run("333", "completed", "success", created_at="2026-12-11T10:00:00Z"),
            run("333", "completed", "success", run_attempt=2),
            run("333", "completed", "success", event="push"),
            run("333", "completed", "success", head_branch="dev"),
            run("333", "completed", "success", repository={"full_name": "other/adx-dl"}),
        ]]))
        self.assertEqual(sleeps, [])
        # A running build is no longer awaited once the wait budget is spent.
        self.assertIsNone(resolve([[run("333", "in_progress")]], wait_minutes=0))
        self.assertEqual(sleeps, [])
        with self.assertRaises(ValueError):
            resolve([], live_sha="a" * 7)
        # A catalog that does not match the identity recorded in the build fails loudly.
        (fixtures / "333" / "catalog.tar").write_bytes(b"tampered")
        with self.assertRaisesRegex(ValueError, "digest"):
            resolve([[run("333", "completed", "success")]])
        # A build this site published already is never deployed a second time.
        (fixtures / "333" / "catalog.tar").write_bytes(b"catalog-333")
        published = self.root / "published.json"
        published.write_text(json.dumps({"run_id": "333"}), encoding="utf-8")
        self.assertIsNone(resolve([[run("333", "completed", "success")]],
                                  published=published))
        self.assertEqual(sleeps, [])
        published.write_text(json.dumps({"run_id": "111"}), encoding="utf-8")
        self.assertEqual(
            resolve([[run("333", "completed", "success")]], published=published), identity)
        # An unreadable publication record never blocks a deployment.
        published.write_text("{", encoding="utf-8")
        self.assertEqual(
            resolve([[run("333", "completed", "success")]], published=published), identity)


if __name__ == "__main__":
    unittest.main()
