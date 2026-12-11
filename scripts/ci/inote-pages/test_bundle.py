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

    def make_tar(self, bad=None, *, omit=None, redirect=False):
        with tarfile.open(self.archive, "w") as archive:
            root = tarfile.TarInfo(".")
            root.type = tarfile.DIRTYPE
            archive.addfile(root)
            for name in ("index.html", "404.html", "robots.txt", "sitemap.xml", "charts.html", "charts/123.html"):
                if name == omit:
                    continue
                member = tarfile.TarInfo(f"./{name}")
                path = "/charts/123" if name == "charts/123.html" else "/"
                redirect_tag = '<meta http-equiv="refresh" content="0; url=/zht">' if redirect else ""
                body = (f'<html lang="zh-Hant"><link rel="canonical" href="{self.origin}{path}">'
                        f'{redirect_tag}</html>').encode()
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


if __name__ == "__main__":
    unittest.main()
