import json
import os
import ssl
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.error import HTTPError, URLError
from urllib.parse import quote

from tools.build_catalog import (
    INDEX_URL,
    LXNS_SONG_URL,
    MAIDATA_BASE,
    MEDIA_BASE,
    _aliases_for,
    _apply_utage_kanji,
    _carry_forward_timestamps,
    _content_fingerprint,
    _is_utage,
    _report_utage_signal_conflicts,
    build_catalog,
    enrich_aliases,
    fetch_alias_map,
    fetch_utage_kanji_map,
)
from tools.mirror_chart_assets import mirror_chart_assets
from tools.remote_catalog import fetch_text


def _media_url(relative_path: str) -> str:
    return MEDIA_BASE + quote(relative_path, safe="/")


def _maidata_url(relative_path: str) -> str:
    return MAIDATA_BASE + quote(relative_path, safe="/")


# The remote index now names chart folders by shortid under a numeric versionid
# dir (e.g. "14/10146"), so cabinet is derived from the shortid, not a folder
# prefix. See tools.build_catalog._resolve_name_cabinet.
SAMPLE_INDEX = json.dumps(
    [
        {
            "title": "コネクト",
            "artist": "ClariS",
            "shortid": "10146",
            "version": "でらっくす PLUS",
            "versionid": 14,
            "genre": "POPSアニメ",
            "bpm": 175,
            "first": 0,
            "path": "14/10146",
            "files": {
                "maidata": "14/10146/maidata.txt",
                "audio": "14/10146/track.mp3",
                "bg": "14/10146/bg.png",
                "pv": "14/10146/pv.mp4",
            },
            "difficulties": [
                {"slot": 2, "name": "Basic", "level": "4.0", "designer": None, "has_notes": True},
                {"slot": 5, "name": "Master", "level": "13.4", "designer": "Charter", "has_notes": True},
                {"slot": 6, "name": "Re:Master", "level": "0", "designer": None, "has_notes": False},
            ],
        },
        {
            "title": "Bare Song",
            "artist": "Nobody",
            "shortid": "146",
            "version": "FiNALE",
            "versionid": 12,
            "genre": "",
            "bpm": None,
            "first": 0,
            "path": "12/146",
            "files": {
                "maidata": "12/146/maidata.txt",
                "audio": "12/146/track.mp3",
                "bg": "12/146/bg.png",
                "pv": "",
            },
            "difficulties": [
                {"slot": 3, "name": "Advanced", "level": "7.0", "designer": None, "has_notes": True},
            ],
        },
    ],
    ensure_ascii=False,
)

# A UTAGE (宴) chart: shortid >= 100000, and the 宴-character rides in the title
# as a "[X]" prefix (there is no folder prefix to read anymore).
UTAGE_INDEX = json.dumps(
    [
        {
            "title": "[協]太陽系デスコ",
            "artist": "ナユタン星人",
            "shortid": "111069",
            "version": "PRiSM",
            "versionid": 23,
            "genre": "",
            "bpm": 160,
            "first": 0,
            "path": "23/111069",
            "files": {
                "maidata": "23/111069/maidata.txt",
                "audio": "23/111069/track.mp3",
                "bg": "23/111069/bg.png",
                "pv": "",
            },
            "difficulties": [
                {"slot": 7, "name": "U·TAGE", "level": "14", "designer": None, "has_notes": True},
            ],
        },
    ],
    ensure_ascii=False,
)


class BuildCatalogTests(unittest.TestCase):
    def test_authoritative_catalog_and_maidata_use_alice(self) -> None:
        self.assertEqual(
            INDEX_URL, "https://astrodx-charts-alice.saop.cc/index.json"
        )
        self.assertEqual(MAIDATA_BASE, "https://astrodx-charts-alice.saop.cc/")

    def _build(self) -> dict:
        with TemporaryDirectory() as temp_dir:
            catalog_path = build_catalog(
                Path(temp_dir),
                fetch_text=lambda _url: SAMPLE_INDEX,
                download_media=False,
            )
            return json.loads(catalog_path.read_text(encoding="utf-8"))

    def test_transforms_index_into_catalog_entries(self) -> None:
        catalog = self._build()
        self.assertEqual(catalog["total_entries"], 2)
        # Entries are sorted by id: "10146" (CJK stripped) < "146-bare-song".
        konekto = catalog["entries"][0]

        self.assertEqual(konekto["title"], "コネクト")
        self.assertEqual(konekto["artist"], "ClariS")
        # Version is canonicalized from versionid (14 -> maimai DX PLUS).
        self.assertEqual(konekto["version"], "maimai DX PLUS")
        self.assertEqual(konekto["versionid"], 14)
        self.assertEqual(konekto["subcategory"], "maimai DX PLUS")
        # Canonical slug is the numeric shortid (no readable-name alias).
        self.assertEqual(konekto["remote_dir_name"], "コネクト")
        self.assertEqual(konekto["slug"], "10146")
        self.assertEqual(konekto["cabinet"], "DX")
        self.assertEqual(konekto["short_id"], "10146")
        self.assertEqual(konekto["bpm"], 175)
        self.assertEqual(
            konekto["files"]["maidata"],
            _maidata_url("14/10146/maidata.txt"),
        )
        self.assertEqual(
            konekto["media"]["cover_url"],
            _media_url("14/10146/bg.png"),
        )
        # Display covers default to the R2 copies alongside bg.png (no local mirror).
        self.assertEqual(konekto["media"]["cover_avif"], _media_url("14/10146/bg.avif"))
        self.assertEqual(konekto["media"]["cover_webp"], _media_url("14/10146/bg.webp"))
        self.assertTrue(konekto["assets"]["has_pv"])
        self.assertTrue(konekto["assets"]["has_dx_chart"])

    def test_reuses_video_size_only_when_the_object_url_is_unchanged(self) -> None:
        with TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            path = build_catalog(root, fetch_text=lambda _url: SAMPLE_INDEX, download_media=False)
            previous = json.loads(path.read_text(encoding="utf-8"))
            previous["entries"][0]["file_bytes"] = {"pv": 123, "audio": 456}
            path.write_text(json.dumps(previous), encoding="utf-8")

            build_catalog(root, fetch_text=lambda _url: SAMPLE_INDEX, download_media=False)
            same = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(same["entries"][0]["file_bytes"], {"pv": 123})

            items = json.loads(SAMPLE_INDEX)
            video = next(item for item in items if item["files"].get("pv"))
            video["files"]["pv"] = "14/10146/replacement.mp4"
            build_catalog(root, fetch_text=lambda _url: json.dumps(items), download_media=False)
            changed = json.loads(path.read_text(encoding="utf-8"))
            self.assertNotIn("file_bytes", changed["entries"][0])

    def test_only_playable_difficulties_with_source_names(self) -> None:
        konekto = self._build()["entries"][0]
        # The has_notes=False Re:Master row is dropped; names come from the source.
        self.assertEqual(
            konekto["difficulties"],
            [
                {"slot": 2, "name": "Basic", "level": "4.0", "designer": ""},
                {"slot": 5, "name": "Master", "level": "13.4", "designer": "Charter"},
            ],
        )

    def test_missing_pv_and_standard_cabinet(self) -> None:
        bare = self._build()["entries"][1]
        self.assertEqual(bare["version"], "maimai FiNALE")
        # shortid 146 (< 10000) => Standard cabinet.
        self.assertEqual(bare["cabinet"], "SD")
        self.assertEqual(bare["short_id"], "146")
        self.assertEqual(bare["files"]["pv"], "")
        self.assertEqual(bare["media"]["pv_url"], "")
        self.assertFalse(bare["assets"]["has_pv"])
        self.assertFalse(bare["assets"]["has_dx_chart"])
        self.assertEqual(bare["download_mode"], "onsite")

    def test_utage_cabinet_and_name_from_title_prefix(self) -> None:
        with TemporaryDirectory() as temp_dir:
            catalog_path = build_catalog(
                Path(temp_dir),
                fetch_text=lambda _url: UTAGE_INDEX,
                download_media=False,
            )
            entry = json.loads(catalog_path.read_text(encoding="utf-8"))["entries"][0]
        # shortid >= 100000 => UTAGE; the 宴-character is recovered from the
        # title's "[X]" prefix, and the display name drops that prefix.
        self.assertEqual(entry["cabinet"], "協")
        self.assertEqual(entry["title"], "[協]太陽系デスコ")
        self.assertEqual(entry["remote_dir_name"], "太陽系デスコ")
        self.assertEqual(entry["slug"], "111069")
        self.assertEqual(entry["version"], "maimai DX PRiSM")
        self.assertFalse(entry["assets"]["has_dx_chart"])

    def test_utage_difficulty_is_named_utage_whatever_slot_it_sits_in(self) -> None:
        # Upstream packs 宴 charts inconsistently: usually inote_7, but some land in
        # inote_2 and index.py then names them after that slot ("Basic") — wrong for a
        # 宴 chart. shortid >= 100000 wins over the slot's name.
        index = json.loads(UTAGE_INDEX)
        index[0]["difficulties"] = [
            {"slot": 2, "name": "Basic", "level": "13.0", "designer": None, "has_notes": True},
        ]
        with TemporaryDirectory() as temp_dir:
            catalog_path = build_catalog(
                Path(temp_dir),
                fetch_text=lambda _url: json.dumps(index),
                download_media=False,
            )
            entry = json.loads(catalog_path.read_text(encoding="utf-8"))["entries"][0]
        self.assertEqual(entry["difficulties"][0]["name"], "Utage")
        self.assertEqual(entry["difficulties"][0]["slot"], 2)  # slot itself is preserved
        self.assertEqual(entry["difficulties"][0]["level"], "13.0")

    def test_non_utage_difficulty_keeps_its_upstream_name(self) -> None:
        entry = self._build()["entries"][1]  # shortid 146 => ST, not UTAGE
        self.assertTrue(entry["difficulties"])
        self.assertNotIn("Utage", [d["name"] for d in entry["difficulties"]])

    def test_utage_kanji_variants_are_normalized(self) -> None:
        # Upstream is not glyph-consistent: 3 charts carry the Chinese 藏 where the
        # rest use the Japanese 蔵, which would split one 宴 type in two.
        index = json.loads(UTAGE_INDEX)
        index[0]["title"] = "[藏]幻想のサテライト"
        with TemporaryDirectory() as temp_dir:
            catalog_path = build_catalog(
                Path(temp_dir),
                fetch_text=lambda _url: json.dumps(index),
                download_media=False,
            )
            entry = json.loads(catalog_path.read_text(encoding="utf-8"))["entries"][0]
        self.assertEqual(entry["cabinet"], "蔵")
        self.assertEqual(entry["remote_dir_name"], "幻想のサテライト")

    def test_bracketed_title_on_a_normal_chart_is_not_read_as_utage(self) -> None:
        # A real DX chart is titled "[X]" (shortid 11455). The prefix is only a 宴
        # marker once the shortid says the chart is UTAGE — never on its own.
        index = json.loads(SAMPLE_INDEX)
        index[0]["title"] = "[X]"
        with TemporaryDirectory() as temp_dir:
            catalog_path = build_catalog(
                Path(temp_dir),
                fetch_text=lambda _url: json.dumps(index),
                download_media=False,
            )
            entries = json.loads(catalog_path.read_text(encoding="utf-8"))["entries"]
        entry = next(e for e in entries if e["short_id"] == "10146")
        self.assertEqual(entry["cabinet"], "DX")
        self.assertEqual(entry["remote_dir_name"], "[X]")

    def test_utage_signals_flag_upstream_drift(self) -> None:
        agreeing = {
            "shortid": "111069",
            "genreid": 107,
            "difficulties": [{"slot": 7, "name": "Utage"}],
        }
        self.assertEqual(_report_utage_signal_conflicts([agreeing]), [])
        self.assertTrue(_is_utage(agreeing))

        # A chart whose genre says 宴 but whose id and slot say otherwise: reported,
        # and the shortid — the signal that survived the old index shape — decides.
        drifted = {
            "shortid": "11069",
            "title": "コネクト",
            "genreid": 107,
            "difficulties": [{"slot": 5, "name": "Master"}],
        }
        self.assertEqual(len(_report_utage_signal_conflicts([drifted])), 1)
        self.assertFalse(_is_utage(drifted))

    def test_lxns_kanji_overrides_a_mismatched_title_prefix(self) -> None:
        payload = json.dumps(
            {
                "songs": [
                    {
                        "id": 111069,
                        "difficulties": {"utage": [{"kanji": "協"}], "dx": []},
                    }
                ]
            }
        )
        kanji_map = fetch_utage_kanji_map(fetch_text=lambda _url: payload)
        self.assertEqual(kanji_map, {111069: "協"})

        entries = [
            {"short_id": "111069", "title": "[叶]太陽系デスコ", "cabinet": "叶"},
            {"short_id": "111070", "title": "[奏]なにか", "cabinet": "奏"},  # not in lxns
            {"short_id": "10146", "title": "コネクト", "cabinet": "DX"},  # not utage
        ]
        self.assertEqual(_apply_utage_kanji(entries, kanji_map), (1, 1))
        self.assertEqual([e["cabinet"] for e in entries], ["協", "奏", "DX"])

    def test_lxns_kanji_source_failure_leaves_cabinets_untouched(self) -> None:
        def boom(_url: str) -> str:
            raise URLError("offline")

        self.assertEqual(fetch_utage_kanji_map(fetch_text=boom), {})
        entries = [{"short_id": "111069", "title": "[協]x", "cabinet": "協"}]
        self.assertEqual(_apply_utage_kanji(entries, {}), (0, 0))
        self.assertEqual(entries[0]["cabinet"], "協")

    def test_lxns_song_list_is_the_kanji_source(self) -> None:
        self.assertEqual(LXNS_SONG_URL, "https://maimai.lxns.net/api/v0/maimai/song/list")

    def test_catalog_categories_list_distinct_versions(self) -> None:
        catalog = self._build()
        self.assertEqual(
            catalog["categories"]["Remote"], ["maimai DX PLUS", "maimai FiNALE"]
        )

    def test_mirrors_download_assets_by_route_id(self) -> None:
        seen_urls: list[str] = []

        def fake_fetch_bytes(url: str) -> bytes:
            seen_urls.append(url)
            return f"bytes:{url}".encode()

        with TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            mirror_chart_assets(
                root,
                fetch_text=lambda _url: SAMPLE_INDEX,
                fetch_bytes=fake_fetch_bytes,
                max_workers=1,
            )

            # Only maidata is mirrored locally now; bg.png is served from R2.
            self.assertTrue((root / "apps/web/public/adxcs/10146/maidata.txt").exists())
            self.assertTrue((root / "apps/web/public/adxcs/146/maidata.txt").exists())
            self.assertFalse((root / "apps/web/public/adxcs/10146/bg.png").exists())
            self.assertFalse((root / "apps/web/public/adxcs/146/bg.png").exists())

        # maidata is mirrored from Alice rather than the primary R2 media route.
        self.assertIn(_maidata_url("14/10146/maidata.txt"), seen_urls)
        self.assertNotIn(_media_url("14/10146/bg.png"), seen_urls)
        self.assertNotIn(_maidata_url("14/10146/bg.png"), seen_urls)

    def test_downloads_cover_images_as_local_avif(self) -> None:
        seen_exts: list[str] = []

        def fake_avif(data: bytes, src_ext: str) -> bytes:
            seen_exts.append(src_ext)
            return b"AVIFDATA"

        def fake_webp(data: bytes, src_ext: str) -> bytes:
            return b"WEBPDATA"

        with TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            media_root = root / "media"
            catalog_path = build_catalog(
                root,
                fetch_text=lambda _url: SAMPLE_INDEX,
                fetch_bytes=lambda _url: b"PNGDATA",
                to_avif=fake_avif,
                to_webp=fake_webp,
                download_media=True,
                media_root=media_root,
            )
            catalog = json.loads(catalog_path.read_text(encoding="utf-8"))

            konekto = catalog["entries"][0]  # slug "10146"
            # Display points at the local AVIF (primary) + WebP (fallback) copies...
            self.assertEqual(konekto["media"]["cover_avif"], "/covers/10146.avif")
            self.assertEqual(konekto["media"]["cover_webp"], "/covers/10146.webp")
            # ...while cover_url and files.background keep the remote original
            # (used by the .adx download and OG/social images).
            self.assertEqual(
                konekto["media"]["cover_url"],
                _media_url("14/10146/bg.png"),
            )
            self.assertEqual(
                konekto["files"]["background"],
                _media_url("14/10146/bg.png"),
            )
            # Audio/PV always stay remote.
            self.assertEqual(
                konekto["media"]["audio_url"],
                _media_url("14/10146/track.mp3"),
            )
            saved = media_root / "10146.avif"
            self.assertTrue(saved.exists())
            self.assertEqual(saved.read_bytes(), b"AVIFDATA")
            saved_webp = media_root / "10146.webp"
            self.assertTrue(saved_webp.exists())
            self.assertEqual(saved_webp.read_bytes(), b"WEBPDATA")

        self.assertIn(".png", seen_exts)  # the source ext is passed to the converter

    def test_keeps_remote_cover_when_download_fails(self) -> None:
        def boom(_url: str) -> bytes:
            raise RuntimeError("network down")

        with TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            catalog_path = build_catalog(
                root,
                fetch_text=lambda _url: SAMPLE_INDEX,
                fetch_bytes=boom,
                to_avif=lambda _data, _ext: b"AVIFDATA",
                to_webp=lambda _data, _ext: b"WEBPDATA",
                download_media=True,
                media_root=root / "media",
            )
            konekto = json.loads(catalog_path.read_text(encoding="utf-8"))["entries"][0]

        # A failed download leaves both local copies empty and the remote URL intact.
        self.assertEqual(konekto["media"]["cover_avif"], "")
        self.assertEqual(konekto["media"]["cover_webp"], "")
        self.assertEqual(
            konekto["media"]["cover_url"],
            _media_url("14/10146/bg.png"),
        )

    def test_keeps_remote_cover_when_conversion_unavailable(self) -> None:
        with TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            catalog_path = build_catalog(
                root,
                fetch_text=lambda _url: SAMPLE_INDEX,
                fetch_bytes=lambda _url: b"PNGDATA",
                to_avif=lambda _data, _ext: None,  # avifenc missing / encode failed
                to_webp=lambda _data, _ext: None,  # cwebp missing / encode failed
                download_media=True,
                media_root=root / "media",
            )
            konekto = json.loads(catalog_path.read_text(encoding="utf-8"))["entries"][0]

        # Neither local copy written; display falls back to the remote cover.
        self.assertEqual(konekto["media"]["cover_avif"], "")
        self.assertEqual(konekto["media"]["cover_webp"], "")
        self.assertEqual(
            konekto["media"]["cover_url"],
            _media_url("14/10146/bg.png"),
        )

    def test_uses_webp_when_only_avif_conversion_fails(self) -> None:
        with TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            media_root = root / "media"
            catalog_path = build_catalog(
                root,
                fetch_text=lambda _url: SAMPLE_INDEX,
                fetch_bytes=lambda _url: b"PNGDATA",
                to_avif=lambda _data, _ext: None,  # avif encode failed
                to_webp=lambda _data, _ext: b"WEBPDATA",  # but webp succeeds
                download_media=True,
                media_root=media_root,
            )
            konekto = json.loads(catalog_path.read_text(encoding="utf-8"))["entries"][0]

            # AVIF missing but WebP succeeded: display uses the local WebP tier; the
            # two formats are converted independently from the single download.
            self.assertEqual(konekto["media"]["cover_avif"], "")
            self.assertEqual(konekto["media"]["cover_webp"], "/covers/10146.webp")
            self.assertTrue((media_root / "10146.webp").exists())
            self.assertFalse((media_root / "10146.avif").exists())

    def test_covers_point_at_r2_without_local_mirror(self) -> None:
        def fetch_should_not_run(_url: str) -> bytes:
            raise AssertionError("R2-cover mode must not download covers")

        with TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            media_root = root / "media"
            # Anything other than ASTRODX_COVERS=local skips the mirror -> R2 covers.
            with patch.dict(os.environ, {"ASTRODX_COVERS": "remote"}):
                catalog_path = build_catalog(
                    root,
                    fetch_text=lambda _url: SAMPLE_INDEX,
                    fetch_bytes=fetch_should_not_run,
                    to_avif=lambda _data, _ext: b"AVIFDATA",
                    to_webp=lambda _data, _ext: b"WEBPDATA",
                    media_root=media_root,
                )
            konekto = json.loads(catalog_path.read_text(encoding="utf-8"))["entries"][0]
            # No local mirror; display covers point at the R2 bg.avif/bg.webp.
            self.assertEqual(konekto["media"]["cover_avif"], _media_url("14/10146/bg.avif"))
            self.assertEqual(konekto["media"]["cover_webp"], _media_url("14/10146/bg.webp"))
            self.assertEqual(
                konekto["media"]["cover_url"],
                _media_url("14/10146/bg.png"),
            )
            self.assertFalse(media_root.exists())

    def test_fetch_text_retries_without_ssl_verification_on_certificate_error(self) -> None:
        calls: list[object] = []

        class FakeResponse:
            def __enter__(self) -> "FakeResponse":
                return self

            def __exit__(self, exc_type, exc, tb) -> None:
                return None

            def read(self) -> bytes:
                return b"ok"

        def fake_urlopen(request, context=None, timeout=0):
            calls.append(context)
            if len(calls) == 1:
                raise URLError(
                    ssl.SSLCertVerificationError(
                        1,
                        "certificate verify failed: unable to get local issuer certificate",
                    )
                )
            return FakeResponse()

        with patch("tools.remote_catalog.urlopen", side_effect=fake_urlopen):
            self.assertEqual(fetch_text("https://example.test/"), "ok")

        self.assertIsNone(calls[0])
        self.assertIsNotNone(calls[1])

    def test_fetch_text_retries_on_transient_timeout(self) -> None:
        class FakeResponse:
            def __enter__(self) -> "FakeResponse":
                return self

            def __exit__(self, exc_type, exc, tb) -> None:
                return None

            def read(self) -> bytes:
                return b"recovered"

        attempts = {"n": 0}

        def flaky_urlopen(request, context=None, timeout=0):
            attempts["n"] += 1
            if attempts["n"] < 3:
                raise TimeoutError("The read operation timed out")
            return FakeResponse()

        with patch("tools.remote_catalog.time.sleep") as sleep, patch(
            "tools.remote_catalog.urlopen", side_effect=flaky_urlopen
        ):
            self.assertEqual(fetch_text("https://example.test/"), "recovered")

        self.assertEqual(attempts["n"], 3)  # failed twice, then succeeded
        self.assertEqual(sleep.call_count, 2)  # backed off between attempts

    def test_fetch_text_does_not_retry_on_permanent_http_error(self) -> None:
        attempts = {"n": 0}

        def not_found(request, context=None, timeout=0):
            attempts["n"] += 1
            raise HTTPError("https://example.test/", 404, "Not Found", {}, None)

        with patch("tools.remote_catalog.time.sleep") as sleep, patch(
            "tools.remote_catalog.urlopen", side_effect=not_found
        ):
            with self.assertRaises(HTTPError):
                fetch_text("https://example.test/")

        self.assertEqual(attempts["n"], 1)  # 404 is permanent — no retry
        sleep.assert_not_called()

    def test_fetch_text_retries_on_cloudflare_origin_error(self) -> None:
        # This is what actually broke the 2026-09-18 scheduled build: the
        # Cloudflare-fronted origin blipped and returned 530 (usually paired
        # with a 1xxx origin error), which wasn't in _RETRYABLE_HTTP_STATUS,
        # so the fetch failed after a single 0.25s attempt instead of
        # retrying. 530 describes the origin/network being unreachable, not
        # a static misconfiguration, so it should recover on a later retry.
        class FakeResponse:
            def __enter__(self) -> "FakeResponse":
                return self

            def __exit__(self, exc_type, exc, tb) -> None:
                return None

            def read(self) -> bytes:
                return b"recovered"

        attempts = {"n": 0}

        def flaky_urlopen(request, context=None, timeout=0):
            attempts["n"] += 1
            if attempts["n"] < 2:
                raise HTTPError(
                    "https://example.test/", 530, "Origin DNS Error", {}, None
                )
            return FakeResponse()

        with patch("tools.remote_catalog.time.sleep") as sleep, patch(
            "tools.remote_catalog.urlopen", side_effect=flaky_urlopen
        ):
            self.assertEqual(fetch_text("https://example.test/"), "recovered")

        self.assertEqual(attempts["n"], 2)  # failed once, then succeeded
        self.assertEqual(sleep.call_count, 1)  # backed off once

    def test_fetch_text_does_not_retry_on_cloudflare_invalid_origin_certificate(
        self,
    ) -> None:
        # 526 means the origin's own TLS certificate is broken (expired,
        # self-signed, wrong host) — that's a static misconfiguration, not a
        # blip. Retrying moments later hits the exact same bad certificate
        # and fails the same way, so it must not be retried.
        attempts = {"n": 0}

        def invalid_cert(request, context=None, timeout=0):
            attempts["n"] += 1
            raise HTTPError(
                "https://example.test/", 526, "Invalid SSL Certificate", {}, None
            )

        with patch("tools.remote_catalog.time.sleep") as sleep, patch(
            "tools.remote_catalog.urlopen", side_effect=invalid_cert
        ):
            with self.assertRaises(HTTPError):
                fetch_text("https://example.test/")

        self.assertEqual(attempts["n"], 1)  # 526 is permanent — no retry
        sleep.assert_not_called()

    def test_aliases_resolve_with_dx_and_utage_offset_fallback(self) -> None:
        # Lxns keys aliases on the base maimai song id; AstroDX short_ids carry
        # the +10000 (DX) / +100000 (UTAGE) offset, so the lookup de-offsets.
        alias_map = {8: ["真爱歌", "真爱"], 100: ["告诉你的世界"]}
        self.assertEqual(_aliases_for("100", alias_map), ["告诉你的世界"])  # exact
        self.assertEqual(_aliases_for("10008", alias_map), ["真爱歌", "真爱"])  # DX → base 8
        self.assertEqual(_aliases_for("100008", alias_map), ["真爱歌", "真爱"])  # UTAGE → base 8
        self.assertEqual(_aliases_for("999", alias_map), [])  # no alias
        self.assertEqual(_aliases_for("", alias_map), [])  # non-numeric short_id

    def test_aliases_union_offset_and_base_ids(self) -> None:
        # The sources file the same chart under both the offset id and the base
        # id with different aliases on each; a sparse offset entry must not mask
        # the base one (the real case: "dragoon" under 10367 vs 15 under 367).
        alias_map = {10367: ["dragoon"], 367: ["dragoon", "龙", "白龙"]}
        self.assertEqual(_aliases_for("10367", alias_map), ["dragoon", "龙", "白龙"])

    def test_aliases_union_dedupes_case_insensitively_keeping_first_seen(self) -> None:
        alias_map = {10008: ["Dragoon", "真爱"], 8: ["DRAGOON", "真爱歌"]}
        self.assertEqual(_aliases_for("10008", alias_map), ["Dragoon", "真爱", "真爱歌"])

    def test_fetch_alias_map_is_non_fatal_on_unexpected_payload(self) -> None:
        # A non-dict payload (e.g. an HTML error page parsed as JSON list) must
        # not break the build — it yields an empty map.
        self.assertEqual(fetch_alias_map(lambda _url: "[]"), {})
        self.assertEqual(
            fetch_alias_map(lambda _url: json.dumps({"aliases": [{"song_id": 8, "aliases": ["真爱"]}]})),
            {8: ["真爱"]},
        )

    def test_fetch_alias_map_unions_lxns_and_yuzuchan(self) -> None:
        lxns = json.dumps({"aliases": [{"song_id": 100, "aliases": ["告诉你的世界"]}]})
        yuzu = json.dumps(
            {"content": [{"SongID": 100, "Alias": ["告诉你的世界", "Tell Your World", "tyw"]}]}
        )

        def fetch(url: str) -> str:
            return yuzu if "yuzuchan" in url else lxns

        merged = fetch_alias_map(fetch)
        # Unioned, lxns first, yuzuchan extras appended, case-insensitive dedup of
        # the shared "告诉你的世界".
        self.assertEqual(merged, {100: ["告诉你的世界", "Tell Your World", "tyw"]})

    def test_alias_feeds_merge_duplicate_ids_and_ignore_broken_rows(self) -> None:
        lxns = {"aliases": [
            None, {"song_id": True, "aliases": ["bad"]},
            {"song_id": 8, "aliases": "not a list"},
            {"song_id": 8, "aliases": ["True Love", None]},
            {"song_id": 8, "aliases": ["TRUE LOVE", "真爱歌"]},
        ]}
        yuzu = {"content": [{"SongID": 8, "Alias": ["真爱歌", "真爱"]}]}
        merged = fetch_alias_map(lambda url: json.dumps(yuzu if "yuzuchan" in url else lxns))
        self.assertEqual(merged, {8: ["True Love", "真爱歌", "真爱"]})

    def test_fetch_alias_map_survives_one_failing_source(self) -> None:
        def fetch(url: str) -> str:
            if "yuzuchan" in url:
                raise URLError("yuzuchan down")
            return json.dumps({"aliases": [{"song_id": 8, "aliases": ["真爱"]}]})

        # lxns still contributes even though yuzuchan errored.
        self.assertEqual(fetch_alias_map(fetch), {8: ["真爱"]})

    def test_alias_refresh_keeps_saved_names_during_outages_and_accepts_later_removals(self) -> None:
        with TemporaryDirectory() as folder:
            root = Path(folder)
            path = root / "data/catalog/index.json"
            path.parent.mkdir(parents=True)
            path.write_text(json.dumps({"entries": [
                {"short_id": "10008", "aliases": ["DX", "真爱"]},
                {"short_id": "8", "aliases": ["真爱"]},
            ]}), encoding="utf-8")
            lxns = json.dumps({"aliases": [{"song_id": 8, "aliases": ["新别名"]}]})
            yuzu = json.dumps({"content": [{"SongID": 10008, "Alias": ["新DX"]}]})

            def refresh(fetch):
                enrich_aliases(root, fetch)
                return [row["aliases"] for row in json.loads(path.read_text(encoding="utf-8"))["entries"]]

            def offline(_url):
                raise URLError("offline")

            self.assertEqual(refresh(offline), [["DX", "真爱"], ["真爱"]])
            partial = refresh(lambda url: '{"content": []}' if "yuzuchan" in url else lxns)
            self.assertIn("DX", partial[0])
            self.assertIn("新别名", partial[0])
            self.assertNotIn("DX", partial[1])
            self.assertIn("真爱", partial[1])
            self.assertEqual(refresh(lambda url: yuzu if "yuzuchan" in url else lxns),
                             [["新DX", "新别名"], ["新别名"]])


class EnrichedFieldFingerprintTests(unittest.TestCase):
    """The enrichment pass must not make the next build restamp the catalog.

    apps/web/scripts/enrich-chart-details.ts writes note counts, durations, BPM
    ranges, sizes and romaji into index.json after the build. The next build
    reads that file back as "previous entries" — so if any enriched field
    counted towards the content fingerprint, every entry would look changed and
    all 1800+ `imported_at` values (and therefore every sitemap `lastmod`) would
    be rewritten on each run.
    """

    def _base_entry(self) -> dict:
        return {
            "id": "chart-1",
            "title": "シスターに懺悔を",
            "title_en": "",
            "artist": "廃原メモリ",
            "artist_en": "",
            "bpm": 180,
            "difficulties": [{"slot": 4, "name": "Expert", "level": "10.6", "designer": "-"}],
            "media": {"cover_avif": "", "cover_webp": ""},
            "imported_at": "2026-01-01T00:00:00+00:00",
        }

    def test_enriched_entry_fields_do_not_change_the_fingerprint(self) -> None:
        plain = self._base_entry()
        enriched = self._base_entry()
        enriched.update(
            {
                "title_en": "Confess to the Sister",
                "artist_en": "Haibara Memory",
                "title_romaji": "shisutaani懺悔wo",
                "artist_romaji": "廃原memori",
                "duration_ms": 118_000,
                "bpm_min": 90,
                "bpm_max": 240,
                "file_bytes": {"maidata": 4957, "audio": 3_437_279},
            }
        )

        self.assertEqual(_content_fingerprint(plain), _content_fingerprint(enriched))

    def test_enriched_difficulty_fields_do_not_change_the_fingerprint(self) -> None:
        plain = self._base_entry()
        enriched = self._base_entry()
        enriched["difficulties"][0]["notes"] = {
            "tap": 296, "hold": 16, "slide": 33,
            "touch": 0, "touch_hold": 0, "break": 23, "total": 368,
        }
        enriched["difficulties"][0]["duration_ms"] = 98_324

        self.assertEqual(_content_fingerprint(plain), _content_fingerprint(enriched))

    def test_real_content_changes_still_change_the_fingerprint(self) -> None:
        plain = self._base_entry()
        changed = self._base_entry()
        changed["difficulties"][0]["level"] = "10.9"

        self.assertNotEqual(_content_fingerprint(plain), _content_fingerprint(changed))

    def test_carry_forward_keeps_timestamps_across_an_enriched_previous_build(self) -> None:
        previous = self._base_entry()
        previous["title_en"] = "Confess to the Sister"
        previous["duration_ms"] = 118_000
        previous["difficulties"][0]["notes"] = {"total": 368}
        fresh = self._base_entry()
        fresh["imported_at"] = "2026-08-10T00:00:00+00:00"

        carried = _carry_forward_timestamps([fresh], [previous])

        self.assertEqual(carried, 1)
        self.assertEqual(fresh["imported_at"], "2026-01-01T00:00:00+00:00")



class AddedAtTests(unittest.TestCase):
    """added_at records when a chart first entered the archive and is never
    restamped, unlike imported_at, which moves whenever the content changes."""

    def _entry(self, **overrides) -> dict:
        entry = {
            "id": "12007-irregular",
            "short_id": "12007",
            "title": "イレギュラーマン",
            "difficulties": [{"slot": 4, "name": "Expert", "level": "11.0", "designer": "サファ太"}],
            "media": {"cover_avif": "", "cover_webp": ""},
            "imported_at": "2026-09-27T01:34:39+00:00",
        }
        entry.update(overrides)
        return entry

    def test_a_new_entry_is_added_at_this_build(self) -> None:
        fresh = self._entry()

        _carry_forward_timestamps([fresh], [])

        self.assertEqual(fresh["added_at"], "2026-09-27T01:34:39+00:00")

    def test_a_content_change_restamps_imported_at_but_not_added_at(self) -> None:
        previous = self._entry(
            imported_at="2026-09-08T00:00:00+00:00", added_at="2026-09-07T03:46:00+00:00"
        )
        fresh = self._entry(
            difficulties=[
                {"slot": 2, "name": "Basic", "level": "5.0", "designer": "-"},
                {"slot": 4, "name": "Expert", "level": "11.0", "designer": "サファ太"},
            ]
        )

        carried = _carry_forward_timestamps([fresh], [previous])

        self.assertEqual(carried, 0)
        self.assertEqual(fresh["imported_at"], "2026-09-27T01:34:39+00:00")
        self.assertEqual(fresh["added_at"], "2026-09-07T03:46:00+00:00")

    def test_an_unchanged_entry_keeps_both_timestamps(self) -> None:
        previous = self._entry(
            imported_at="2026-09-08T00:00:00+00:00", added_at="2026-09-07T03:46:00+00:00"
        )
        fresh = self._entry()

        carried = _carry_forward_timestamps([fresh], [previous])

        self.assertEqual(carried, 1)
        self.assertEqual(fresh["imported_at"], "2026-09-08T00:00:00+00:00")
        self.assertEqual(fresh["added_at"], "2026-09-07T03:46:00+00:00")

    def test_a_previous_catalog_without_added_at_falls_back_to_its_imported_at(self) -> None:
        previous = self._entry(imported_at="2026-07-13T19:24:00+00:00")
        fresh = self._entry()

        _carry_forward_timestamps([fresh], [previous])

        self.assertEqual(fresh["added_at"], "2026-07-13T19:24:00+00:00")

    def test_added_at_survives_a_retitle_that_changes_the_id(self) -> None:
        previous = self._entry(id="12007-old-title", added_at="2026-09-07T03:46:00+00:00")
        fresh = self._entry(id="12007-new-title")

        carried = _carry_forward_timestamps([fresh], [previous])

        self.assertEqual(carried, 0)
        self.assertEqual(fresh["added_at"], "2026-09-07T03:46:00+00:00")

    def test_added_at_does_not_change_the_fingerprint(self) -> None:
        plain = self._entry()
        stamped = self._entry(added_at="2026-09-07T03:46:00+00:00")

        self.assertEqual(_content_fingerprint(plain), _content_fingerprint(stamped))


class CiBuildCatalogTests(unittest.TestCase):
    """The CI entry keeps publishing the committed catalog when the origin is
    down, but still fails on anything that is not a network error."""

    def test_falls_back_to_the_committed_catalog_when_the_origin_is_unreachable(self) -> None:
        from urllib.error import HTTPError

        from tools import ci_build_catalog

        restored = []

        def build(*_args, **_kwargs):
            raise HTTPError("https://astrodx-charts-alice.saop.cc/index.json", 530, "origin", {}, None)

        with patch("builtins.print") as printed:
            status = ci_build_catalog.main(build=build, restore=lambda: restored.append(True))

        self.assertEqual(status, 0)
        self.assertEqual(restored, [True])
        self.assertIn("Catalog origin unreachable", printed.call_args.args[0])

    def test_other_errors_still_fail_the_build(self) -> None:
        from tools import ci_build_catalog

        def build(*_args, **_kwargs):
            raise ValueError("bad maidata")

        with self.assertRaises(ValueError):
            ci_build_catalog.main(build=build, restore=lambda: None)

if __name__ == "__main__":
    unittest.main()
