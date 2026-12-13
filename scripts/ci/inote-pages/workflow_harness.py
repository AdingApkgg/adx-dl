"""Stub harness for the daily-release workflow steps.

Runs the real `run` blocks of scripts/ci/inote-pages/deploy-pages.yml and of
the resolve job in .github/workflows/build-inote-pages.yml under bash, with a
stub gh/sleep/python3 on PATH and fixtures for the central build artifacts.
Nothing here talks to GitHub.  Usage: workflow_harness.py [<worktree>]
"""

import base64
import contextlib
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import yaml

ROOT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path.cwd()
if not (ROOT / "scripts/ci/inote-pages/bundle.py").is_file():
    raise SystemExit("run this from the source repository, or pass its path")
TEMPLATE = yaml.safe_load(
    (ROOT / "scripts/ci/inote-pages/deploy-pages.yml").read_text(encoding="utf-8")
)
SOURCE = yaml.safe_load(
    (ROOT / ".github/workflows/build-inote-pages.yml").read_text(encoding="utf-8")
)
REAL_PYTHON = shutil.which("python3")
LIVE, OTHER, HEAD = "b" * 40, "c" * 40, "e" * 40
KEY = "b736ff0ebfd4421d37c455504f5d1178"
SITE = "https://adxdls-zht.saop.cc"
SITES = ["https://adxdls.saop.cc"] + [
    f"https://adxdls-{code}.saop.cc"
    for code in ["zht", "ja", "en", "ko", "id", "vi", "ms", "fil"]
]
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok)))
    print(
        ("PASS " if ok else "FAIL ")
        + name
        + (f"  [{detail}]" if detail and not ok else "")
    )


def step(workflow, job, name):
    for candidate in workflow["jobs"][job]["steps"]:
        if candidate.get("name") == name:
            return candidate
    raise SystemExit(f"no step {job}/{name}")


GH_STUB = r"""#!/bin/sh
set -eu
echo "$*" >> "$GH_LOG"
case "$1" in
  api)
    case "$2" in
      repos/AdingApkgg/adx-dl/compare/*)
        jq=0
        for arg in "$@"; do [ "$arg" = "--jq" ] && jq=1; done
        if [ "$jq" = 1 ]; then printf '%s\n' "$COMPARE_STATUS"
        else printf '{"status":"%s"}\n' "$COMPARE_STATUS"; fi ;;
      repos/AdingApkgg/adx-dl/git/ref/tags/*) cat "$TAG_REF" ;;
      repos/AdingApkgg/adx-dl/git/tags/*) cat "$TAG_OBJ" ;;
      repos/AdingApkgg/adx-dl/contents/*) printf '%s' "$CONTENTS" ;;
      'repos/AdingApkgg/adx-dl/actions/workflows/build-inote-pages.yml/runs?branch=main&per_page=30')
        cat "$LISTS/1.json" ;;
      repos/AdingApkgg/adx-dl/actions/runs/*/attempts/*)
        printf '%s\n' "$SOURCE_RUN_JSON" ;;
      repos/*/actions/runs/*/artifacts)
        run_id="$(printf '%s' "$2" | cut -d/ -f6)"
        case " $NO_PUBLICATION_RUNS " in
          *" $run_id "*) printf 'github-pages\n' ;;
          *) printf '%s\n' "$ARTIFACTS" ;;
        esac ;;
      *) echo "unexpected api: $2" >&2; exit 2 ;;
    esac ;;
  run)
    if [ "$2" = list ]; then printf '%s\n' "$LAST_SUCCESS"; exit 0; fi
    id="$3"; name=""; dir=""; prev=""
    for arg in "$@"; do
      if [ "$prev" = "-n" ]; then name="$arg"; fi
      if [ "$prev" = "-D" ]; then dir="$arg"; fi
      prev="$arg"
    done
    if [ "$name" = publication ]; then src="$PUBLISHED"; else src="$FIXTURES/$id"; fi
    if [ -n "$src" ] && [ -d "$src" ]; then
      mkdir -p "$dir"; cp -R "$src/." "$dir/"
    else
      echo "no artifact named $name" >&2; exit 1
    fi ;;
  *) echo "unexpected gh call: $*" >&2; exit 2 ;;
esac
"""
SLEEP_STUB = '#!/bin/sh\necho "$*" >> "$SLEEP_LOG"\n'
if REAL_PYTHON is None:
    raise SystemExit("python3 is required")
PY_STUB = '#!/bin/sh\necho "$*" >> "$PY_LOG"\nexec ' + REAL_PYTHON + ' "$@"\n'


@dataclass
class Result:
    """One executed step: exit code, streams, GITHUB_OUTPUT, logs, work dir."""

    returncode: int
    stdout: str
    stderr: str
    outputs: dict
    logs: dict
    root: Path


def build_run(run_id, source_sha, status="completed", conclusion="success", **changes):
    created = (datetime.now(UTC) - timedelta(minutes=10)).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {
        "id": int(run_id),
        "run_attempt": 1,
        "head_sha": HEAD,
        "status": status,
        "conclusion": conclusion,
        "event": "schedule",
        "path": ".github/workflows/build-inote-pages.yml",
        "head_branch": "main",
        "created_at": created,
        "repository": {"full_name": "AdingApkgg/adx-dl"},
        **changes,
    }


def fixtures(root, runs, published=None):
    fix = root / "fixtures"
    for run_id, sha in (("333", LIVE), ("222", OTHER)):
        directory = fix / run_id
        directory.mkdir(parents=True)
        (directory / "catalog.tar").write_bytes(f"catalog-{run_id}".encode())
        (directory / "source.json").write_text(
            json.dumps(
                {
                    "source_sha": sha,
                    "run_id": run_id,
                    "run_attempt": "1",
                    "event": "schedule",
                    "snapshot_sha256": hashlib.sha256(
                        f"catalog-{run_id}".encode()
                    ).hexdigest(),
                }
            ),
            encoding="utf-8",
        )
    (root / "lists").mkdir()
    (root / "lists" / "1.json").write_text(
        json.dumps({"workflow_runs": runs}), encoding="utf-8"
    )
    if published is not None:
        pub = root / "published"
        pub.mkdir()
        for name, content in published.items():
            (pub / name).write_text(content, encoding="utf-8")
    return fix, root / "published" if published is not None else ""


def exercise(
    workflow,
    job,
    name,
    root,
    *,
    event="workflow_dispatch",
    inputs=None,
    site=SITE,
    values=None,
    resolve_outputs=None,
    extra_env=None,
    annotated=True,
    cwd=None,
):
    candidate = step(workflow, job, name)
    bin_dir = root / "bin"
    bin_dir.mkdir(exist_ok=True)
    (bin_dir / "gh").write_text(GH_STUB)
    (bin_dir / "sleep").write_text(SLEEP_STUB)
    (bin_dir / "python3").write_text(PY_STUB)
    for stub in bin_dir.iterdir():
        stub.chmod(0o755)
    inputs = inputs or {}
    offered = {
        "vars.INOTE_SITE_URL": site,
        "secrets.INOTE_SOURCE_ACTIONS_READ || github.token": "token",
        "github.event_name == 'schedule' || inputs.auto_source": "true"
        if event == "schedule"
        else str(bool(inputs.get("auto_source"))).lower(),
        "inputs.deploy": str(bool(inputs.get("deploy"))).lower(),
        "inputs.source_sha": inputs.get("source_sha", ""),
        "inputs.source_run_id": inputs.get("source_run_id", ""),
        "inputs.source_run_attempt": inputs.get("source_run_attempt", ""),
        "inputs.snapshot_sha256": inputs.get("snapshot_sha256", ""),
        "inputs.deploy_wait_minutes": inputs.get("deploy_wait_minutes", ""),
        "inputs.source || 'inote-live'": inputs.get("source", ""),
        "steps.resolve.outputs.wait_minutes": (resolve_outputs or {}).get(
            "wait_minutes", ""
        ),
        **{
            f"steps.resolve.outputs.{key}": (resolve_outputs or {}).get(key, "")
            for key in (
                "source_sha",
                "run_id",
                "run_attempt",
                "snapshot_sha256",
                "source_head_sha",
            )
        },
        "runner.temp": str(root),
        "github.sha": HEAD,
        "github.token": "token",
    }
    offered.update(values or {})

    def render(text):
        def sub(match):
            expr = match.group(1).strip()
            if expr not in offered:
                raise SystemExit(f"unknown expression: {expr}")
            return str(offered[expr])

        return re.sub(r"\$\{\{(.*?)\}\}", sub, str(text))

    env = {
        "PATH": f"{bin_dir}:{os.environ['PATH']}",
        "HOME": str(root),
        "LC_ALL": "C.UTF-8",
        "GITHUB_OUTPUT": str(root / "out"),
        "GITHUB_ENV": str(root / "genv"),
        "GITHUB_STEP_SUMMARY": str(root / "summary"),
        "RUNNER_TEMP": str(root),
        "GITHUB_REPOSITORY": "AdingApkgg/inote-zht",
        "GITHUB_EVENT_NAME": event,
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_SHA": HEAD,
        "GITHUB_RUN_ID": "999",
        "GITHUB_RUN_ATTEMPT": "1",
        "GH_LOG": str(root / "gh.log"),
        "SLEEP_LOG": str(root / "sleep.log"),
        "PY_LOG": str(root / "py.log"),
        "COMPARE_STATUS": "behind",
        "LAST_SUCCESS": "",
        "TAG_REF": str(root / "tag-ref.json"),
        "TAG_OBJ": str(root / "tag-obj.json"),
        "CONTENTS": base64.b64encode(b"x auto-source y").decode(),
        "LISTS": str(root / "lists"),
        "FIXTURES": str(root / "fixtures"),
        "PUBLISHED": str(root / "published"),
        "ARTIFACTS": "publication\nannounced",
        "NO_PUBLICATION_RUNS": "",
        "SOURCE_RUN_JSON": json.dumps(build_run("333", LIVE)),
    }
    if annotated:
        (root / "tag-ref.json").write_text(
            json.dumps({"object": {"type": "tag", "sha": "d" * 40}})
        )
        (root / "tag-obj.json").write_text(
            json.dumps({"object": {"type": "commit", "sha": LIVE}})
        )
    else:
        (root / "tag-ref.json").write_text(
            json.dumps({"object": {"type": "commit", "sha": LIVE}})
        )
    for key, value in {
        **(workflow["jobs"][job].get("env") or {}),
        **(candidate.get("env") or {}),
    }.items():
        env[key] = render(value)
    env.update(extra_env or {})
    for log in ("gh.log", "sleep.log", "py.log", "out", "summary"):
        (root / log).write_text("")
    # GitHub runs `shell: bash` steps with -e -o pipefail and no profile files.
    proc = subprocess.run(
        ["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", candidate["run"]],
        env=env,
        cwd=cwd or ROOT,
        capture_output=True,
        text=True,
        stdin=subprocess.DEVNULL,
        check=False,
    )
    outputs = dict(
        line.split("=", 1)
        for line in (root / "out").read_text().splitlines()
        if "=" in line
    )
    logs = {
        log: (root / log).read_text()
        for log in ("gh.log", "sleep.log", "py.log", "summary")
    }
    return proc, outputs, logs


def case(label, **kwargs):
    root = Path(tempfile.mkdtemp(prefix="inote-harness-"))
    runs = kwargs.pop("runs", [build_run("333", LIVE), build_run("222", OTHER)])
    published = kwargs.pop("published", None)
    _, pub = fixtures(root, runs, published)
    env = {"PUBLISHED": str(pub) if pub else str(root / "none")}
    env.update(kwargs.pop("extra_env", None) or {})
    proc, outputs, logs = exercise(
        kwargs.pop("workflow", TEMPLATE),
        kwargs.pop("job", "prepare"),
        kwargs.pop("name", "Resolve the exact central build"),
        root,
        event=kwargs.pop("event", "workflow_dispatch"),
        inputs=kwargs.pop("inputs", {}),
        extra_env=env,
        **kwargs,
    )
    return Result(proc.returncode, proc.stdout, proc.stderr, outputs, logs, root)


MANUAL = {
    "source_run_id": "48793152148",
    "source_run_attempt": "1",
    "source_sha": LIVE,
    "snapshot_sha256": "a" * 64,
}
SNAPSHOT = hashlib.sha256(b"catalog-333").hexdigest()
IDENTITY = {
    "source_sha": LIVE,
    "run_id": "333",
    "run_attempt": "1",
    "snapshot_sha256": SNAPSHOT,
}

# --- target template: resolve step -----------------------------------------
NAMED = {
    "source_sha": LIVE,
    "run_id": MANUAL["source_run_id"],
    "run_attempt": "1",
    "snapshot_sha256": MANUAL["snapshot_sha256"],
}
p = case("resolve", inputs={**MANUAL, "deploy": True})
check(
    "manual deploy resolves the named build",
    p.returncode == 0 and p.outputs == {**NAMED, "deploy": "1"},
    f"rc={p.returncode} out={p.outputs} err={p.stderr}",
)
record = json.loads((p.root / "inote-publication/source.json").read_text())
check("manual run records the build identity", record == NAMED, str(record))

p = case("resolve", inputs={**MANUAL, "deploy": False})
check(
    "manual verify-only never deploys",
    p.returncode == 0 and p.outputs.get("deploy") == "0",
)

p = case("resolve", inputs={**MANUAL, "source_run_id": "", "deploy": True})
check(
    "manual run without a run id is refused",
    p.returncode == 1 and "source_run_id" in p.stdout + p.stderr,
    f"rc={p.returncode}",
)
p = case("resolve", inputs={**MANUAL, "source_run_attempt": "2"})
check(
    "replayed attempt is refused",
    p.returncode == 1 and "source_run_attempt" in p.stdout,
)
p = case("resolve", inputs={**MANUAL, "source_sha": "abc"})
check("short source sha is refused", p.returncode == 1 and "source_sha" in p.stdout)

p = case("resolve", inputs={"auto_source": True}, runs=[build_run("222", OTHER)])
check(
    "auto without a live build deploys nothing",
    p.returncode == 0
    and p.outputs.get("deploy") == "0"
    and "No new inote-live build" in p.stdout + p.stderr
    and not (p.root / "inote-publication").exists(),
    f"rc={p.returncode} out={p.outputs} err={p.stderr}",
)

p = case("resolve", inputs={"auto_source": True})
check(
    "auto deploys the newest live build",
    p.returncode == 0
    and p.outputs
    == {**IDENTITY, "source_head_sha": HEAD, "deploy": "1", "wait_minutes": "45"},
    f"rc={p.returncode} out={p.outputs} err={p.stderr}",
)
check(
    "auto selection is written to the summary",
    "Automatic build selection" in p.logs["summary"],
)
check(
    "manual auto run does not wait for a build",
    "--wait-minutes 0" in p.logs["py.log"],
    p.logs["py.log"],
)
check(
    "inote-live is checked against main",
    "repos/AdingApkgg/adx-dl/compare/main..." + LIVE in p.logs["gh.log"],
    p.logs["gh.log"],
)

p = case(
    "resolve",
    inputs={"auto_source": True},
    published={"source.json": json.dumps({"run_id": "333"})},
    extra_env={"LAST_SUCCESS": "777"},
)
check(
    "a build this site published already is skipped",
    p.returncode == 0 and p.outputs.get("deploy") == "0",
    f"rc={p.returncode} out={p.outputs} err={p.stderr}",
)
p = case(
    "resolve",
    inputs={"auto_source": True},
    published={"source.json": json.dumps({"run_id": "111"})},
    extra_env={"LAST_SUCCESS": "777"},
)
check(
    "an older publication does not block",
    p.returncode == 0 and p.outputs.get("deploy") == "1",
)
p = case(
    "resolve",
    inputs={"auto_source": True},
    extra_env={"LAST_SUCCESS": "777", "NO_PUBLICATION_RUNS": "777"},
)
check(
    "a run without a publication record does not block",
    p.returncode == 0
    and p.outputs.get("deploy") == "1"
    and "No earlier publication record" in p.stdout,
    p.stderr,
)
p = case(
    "resolve",
    inputs={"auto_source": True},
    published={"source.json": json.dumps({"run_id": "111"})},
    extra_env={"LAST_SUCCESS": "777", "ARTIFACTS": "publication"},
)
check(
    "an unannounced publication is announced in full next time",
    p.returncode == 0
    and p.outputs.get("deploy") == "1"
    and "never announced" in p.stdout
    and not (p.root / "inote-published/indexnow.json").exists(),
    f"rc={p.returncode}",
)
p = case(
    "resolve",
    inputs={"auto_source": True},
    published={
        "source.json": json.dumps({"run_id": "111"}),
        "indexnow.json": json.dumps({"host": "adxdls-zht.saop.cc"}),
    },
    extra_env={"LAST_SUCCESS": "888\n777", "NO_PUBLICATION_RUNS": "888"},
)
check(
    "a run that skipped does not hide the earlier publication record",
    p.returncode == 0
    and p.outputs.get("deploy") == "1"
    and (p.root / "inote-published/indexnow.json").exists()
    and "never announced" not in p.stdout
    and "run download 777 " in p.logs["gh.log"],
    f"rc={p.returncode} gh={p.logs['gh.log']} err={p.stderr}",
)
p = case("resolve", inputs={"auto_source": True}, extra_env={"COMPARE_STATUS": "ahead"})
check(
    "inote-live ahead of main is refused",
    p.returncode == 1 and "must be on main" in p.stdout,
)
p = case("resolve", inputs={"auto_source": True}, event="schedule")
check(
    "the schedule waits up to 100 minutes for the build",
    "--wait-minutes 100" in p.logs["py.log"],
    p.logs["py.log"],
)
p = case("resolve", inputs={"auto_source": True}, annotated=False)
check(
    "a lightweight inote-live tag resolves too",
    p.returncode == 0 and p.outputs.get("run_id") == "333",
)

# --- target template: the central build attempt check ---------------------
SOURCE_STEP = "Check the exact central build attempt succeeded"
AUTO = {**IDENTITY, "source_head_sha": HEAD}
p = case("source", event="schedule", resolve_outputs=AUTO, name=SOURCE_STEP)
check(
    "a tag build whose run head differs from the build is accepted",
    p.returncode == 0 and p.outputs.get("artifact_name") == "inote-pages-1-zht",
    f"rc={p.returncode} out={p.outputs} err={p.stderr}",
)
p = case("source", resolve_outputs=NAMED, name=SOURCE_STEP)
check(
    "a manual run of a build whose head differs is refused",
    p.returncode == 1
    and "not the specified successful main build attempt" in p.stdout + p.stderr,
    p.stdout + p.stderr,
)
p = case(
    "source",
    resolve_outputs=NAMED,
    name=SOURCE_STEP,
    extra_env={
        "SOURCE_RUN_JSON": json.dumps(build_run("48793152148", LIVE, head_sha=LIVE))
    },
)
check(
    "a manual build whose head is the built commit is accepted",
    p.returncode == 0 and p.outputs.get("artifact_name") == "inote-pages-1-zht",
    p.stdout + p.stderr,
)
p = case(
    "source",
    event="schedule",
    resolve_outputs=AUTO,
    name=SOURCE_STEP,
    extra_env={
        "SOURCE_RUN_JSON": json.dumps(build_run("333", LIVE, conclusion="failure"))
    },
)
check(
    "a failed central build is refused",
    p.returncode == 1
    and "not the specified successful main build attempt" in p.stdout + p.stderr,
    p.stdout + p.stderr,
)

# Every prepare step after the selection is skipped when nothing is deployed.
names = [st.get("name") for st in TEMPLATE["jobs"]["prepare"]["steps"]]
after = names[names.index("Resolve the exact central build") + 2 :]
gated = [st for st in TEMPLATE["jobs"]["prepare"]["steps"] if st.get("name") in after]
check(
    "nothing to deploy skips the rest of the prepare job",
    all(st.get("if") == "steps.resolve.outputs.deploy == '1'" for st in gated),
    str([(st.get("name"), st.get("if")) for st in gated]),
)

# --- target template: stagger step -----------------------------------------
ok, sleeps = True, []
for index, site in enumerate(SITES):
    p = case(
        "stagger",
        name="Wait for the daily source build and this site's turn",
        event="schedule",
        site=site,
    )
    sleeps.append(p.logs["sleep.log"].strip())
    ok = ok and p.returncode == 0 and p.logs["sleep.log"].strip() == str(index * 4 * 60)
check("the nine sites start four minutes apart", ok, str(sleeps))
p = case(
    "stagger",
    name="Wait for the daily source build and this site's turn",
    event="schedule",
    site="https://example.test",
)
check(
    "an unknown site URL is refused",
    p.returncode == 1 and "Unknown INOTE_SITE_URL" in p.stdout,
)
check(
    "manual runs do not stagger",
    step(
        TEMPLATE, "prepare", "Wait for the daily source build and this site's turn"
    ).get("if")
    == "github.event_name == 'schedule'",
)


# --- target template: wait budget ------------------------------------------
def wait_case(inputs, override):
    p = case(
        "wait",
        name="Validate the Pages wait budget",
        inputs=inputs,
        values={"steps.resolve.outputs.wait_minutes": override},
    )
    return p.returncode, p.outputs


check(
    "default wait is 10 minutes",
    wait_case({}, "") == (0, {"wait": "10", "deploy_timeout": "20"}),
)
check(
    "automatic runs wait 45 minutes",
    wait_case({}, "45") == (0, {"wait": "45", "deploy_timeout": "55"}),
)
check(
    "the input still works",
    wait_case({"deploy_wait_minutes": "60"}, "")
    == (0, {"wait": "60", "deploy_timeout": "70"}),
)
check(
    "the automatic wait wins over the input",
    wait_case({"deploy_wait_minutes": "10"}, "45")
    == (0, {"wait": "45", "deploy_timeout": "55"}),
)
check(
    "out-of-range waits are refused",
    wait_case({"deploy_wait_minutes": "9"}, "")[0] == 1
    and wait_case({"deploy_wait_minutes": "abc"}, "")[0] == 1,
)

# --- target template: publication step -------------------------------------
NAME = "Keep the IndexNow payload of this publication"
payload = {
    "host": "adxdls-zht.saop.cc",
    "key": KEY,
    "keyLocation": f"{SITE}/indexnow-{KEY}.txt",
    "urlList": [f"{SITE}/", f"{SITE}/charts/10"],
}
NEW = {**payload, "urlList": [f"{SITE}/", f"{SITE}/charts/11"]}


def publication_case(bundle_payload, previous_payload):
    root = Path(tempfile.mkdtemp(prefix="inote-harness-"))
    bundle, publication, previous = (
        root / "inote-bundle",
        root / "inote-publication",
        root / "inote-published",
    )
    publication.mkdir()
    if bundle_payload is not None:
        bundle.mkdir()
        (bundle / "indexnow.json").write_text(json.dumps(bundle_payload))
    if previous_payload is not None:
        previous.mkdir()
        (previous / "indexnow.json").write_text(json.dumps(previous_payload))
        (previous / "source.json").write_text(json.dumps(IDENTITY))
    proc, outputs, _ = exercise(TEMPLATE, "prepare", NAME, root)
    return proc, outputs, publication


p, out, publication = publication_case(None, None)
check(
    "a bundle without a payload is accepted",
    p.returncode == 0 and "indexnow" not in out,
    p.stderr,
)
p, out, publication = publication_case(NEW, payload)
check(
    "changed URLs are announced",
    p.returncode == 0 and out.get("indexnow") == "1",
    p.stderr,
)
check(
    "the new list is kept for the next comparison",
    json.loads((publication / "indexnow.json").read_text()) == NEW,
)
p, out, publication = publication_case(payload, payload)
check(
    "unchanged URLs are not announced again",
    p.returncode == 0 and "indexnow" not in out,
    str(out),
)
check(
    "the unchanged list is still recorded",
    json.loads((publication / "indexnow.json").read_text()) == payload,
)
p, out, publication = publication_case(NEW, None)
check(
    "a first publication is announced",
    p.returncode == 0 and out.get("indexnow") == "1",
    p.stderr,
)
check(
    "a first publication has nothing to compare with",
    not (publication / "previous").exists(),
)
_, out, publication = publication_case(NEW, payload)
check(
    "the previous list travels with the new publication",
    out.get("indexnow") == "1"
    and sorted(q.name for q in (publication / "previous").iterdir())
    == ["indexnow.json", "source.json"],
)

# --- target template: IndexNow submission -----------------------------------
received = []


def serve(status):
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            length = int(self.headers.get("Content-Length") or 0)
            received.append(
                (
                    self.path,
                    self.headers.get("Content-Type"),
                    json.loads(self.rfile.read(length) or b"{}"),
                )
            )
            body = (
                b'{"returnCode":200}' if status == 200 else b'{"message":"forbidden"}'
            )
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: object) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


NAME = "Announce the published URLs to IndexNow"


def submit(previous):
    """Run the deploy job's IndexNow step with the given previous record."""
    server = serve(200)
    root = Path(tempfile.mkdtemp(prefix="inote-harness-"))
    pub = root / "published"
    pub.mkdir()
    (pub / "source.json").write_text(json.dumps(IDENTITY))
    (pub / "indexnow.json").write_text(json.dumps(payload))
    if previous is not None:
        (pub / "previous").mkdir()
        (pub / "previous/source.json").write_text(json.dumps({"source_sha": LIVE}))
        (pub / "previous/indexnow.json").write_text(json.dumps(previous))
    received.clear()
    proc, _, _ = exercise(
        TEMPLATE,
        "deploy",
        NAME,
        root,
        site=SITE,
        extra_env={
            "PUBLISHED": str(pub),
            "INOTE_INDEXNOW_ENDPOINT": f"http://127.0.0.1:{server.server_port}/indexnow",
        },
    )
    server.shutdown()
    return proc


proc = submit(None)
check(
    "IndexNow receives the whole site list on a code release",
    proc.returncode == 0
    and received == [("/indexnow", "application/json; charset=utf-8", payload)],
    f"rc={proc.returncode} err={proc.stderr} got={received}",
)
proc = submit({**payload, "urlList": payload["urlList"][:-1]})
check(
    "a daily rebuild of the same code announces only the new URLs",
    proc.returncode == 0
    and len(received) == 1
    and received[0][2]["urlList"] == payload["urlList"][-1:],
    f"rc={proc.returncode} got={received}",
)
proc = submit(payload)
check(
    "nothing new is announced without a request",
    proc.returncode == 0 and received == [] and "nothing to announce" in proc.stdout,
    f"rc={proc.returncode} out={proc.stdout} err={proc.stderr}",
)
server = serve(403)
root = Path(tempfile.mkdtemp(prefix="inote-harness-"))
pub = root / "published"
pub.mkdir()
(pub / "source.json").write_text(json.dumps(IDENTITY))
(pub / "indexnow.json").write_text(json.dumps(payload))
proc, _, _ = exercise(
    TEMPLATE,
    "deploy",
    NAME,
    root,
    site=SITE,
    extra_env={
        "PUBLISHED": str(pub),
        "INOTE_INDEXNOW_ENDPOINT": f"http://127.0.0.1:{server.server_port}/indexnow",
    },
)
server.shutdown()
check(
    "a rejected submission fails the step (continue-on-error)",
    proc.returncode != 0 and "403" in proc.stdout + proc.stderr,
    f"rc={proc.returncode}",
)

marker = [
    step
    for step in TEMPLATE["jobs"]["deploy"]["steps"]
    if "announcement marker" in step.get("name", "")
]
check(
    "both marker steps share one condition",
    len(marker) == 2
    and marker[0]["if"] == marker[1]["if"]
    and "steps.announce.outcome == 'success'" in marker[0]["if"]
    and "indexnow != '1'" in marker[0]["if"],
    str([m.get("if") for m in marker]),
)
root = Path(tempfile.mkdtemp(prefix="inote-harness-"))
proc, _, _ = exercise(
    TEMPLATE, "deploy", "Write the announcement marker", root, site=SITE
)
check(
    "the announcement marker is a small text record",
    proc.returncode == 0
    and (root / "inote-announced/announced.txt").read_text()
    == "IndexNow accepted this publication.\n",
    f"rc={proc.returncode} err={proc.stderr}",
)

# --- source workflow: the frozen build identity ------------------------------
root = Path(tempfile.mkdtemp(prefix="inote-harness-tree-"))
tree = root / "tree"
(tree / "scripts/ci/inote-pages").mkdir(parents=True)
(tree / "scripts/ci/inote-pages/bundle.py").write_text(
    'print("c" * 64)\n', encoding="utf-8"
)
(tree / "data/catalog").mkdir(parents=True)
(tree / "data/catalog/index.json").write_text("{}", encoding="utf-8")
proc, outputs, logs = exercise(
    SOURCE,
    "snapshot",
    "Freeze the shared catalog snapshot",
    root,
    cwd=tree,
    values={"needs.resolve.outputs.source_sha": LIVE},
)
identity = None
with contextlib.suppress(OSError, ValueError):
    identity = json.loads((root / "catalog/source.json").read_text(encoding="utf-8"))
check(
    "the frozen snapshot carries a machine-readable build identity",
    proc.returncode == 0
    and identity
    == {
        "source_sha": LIVE,
        "run_id": "999",
        "run_attempt": "1",
        "event": "workflow_dispatch",
        "snapshot_sha256": "c" * 64,
    }
    and outputs.get("sha256") == "c" * 64
    and f"| `source_sha` | `{LIVE}` |" in logs["summary"],
    f"rc={proc.returncode} identity={identity} outputs={outputs} err={proc.stderr}",
)

# --- source workflow: resolve job -------------------------------------------
NAME, JOB = "Resolve the released commit", "resolve"
for label, inputs, status, contents, ok, sha in (
    ("main", {"source": "main"}, "behind", True, True, HEAD),
    ("tag on main", {"source": "inote-live"}, "behind", True, True, LIVE),
    ("tag identical to main", {"source": "inote-live"}, "identical", True, True, LIVE),
    ("tag ahead of main", {"source": "inote-live"}, "ahead", True, False, None),
    ("tag without the tooling", {"source": "inote-live"}, "behind", False, False, None),
):
    contents_b64 = base64.b64encode(b"auto-source" if contents else b"nothing").decode()
    root = Path(tempfile.mkdtemp(prefix="inote-harness-"))
    fixtures(root, [])
    proc, outputs, logs = exercise(
        SOURCE,
        JOB,
        NAME,
        root,
        event="schedule" if label == "main" else "workflow_dispatch",
        inputs=inputs,
        extra_env={
            "COMPARE_STATUS": status,
            "GITHUB_REPOSITORY": "AdingApkgg/adx-dl",
            "CONTENTS": contents_b64,
        },
    )
    check(
        f"source resolve: {label}",
        (proc.returncode == 0) == ok
        and outputs.get("source_sha") == sha
        and (ok or proc.returncode == 1),
        f"rc={proc.returncode} out={outputs} err={proc.stderr} {proc.stdout}",
    )
    if label == "main":
        check(
            "building main needs no GitHub API call",
            logs["gh.log"] == "",
            logs["gh.log"],
        )

failed = [name for name, ok in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
sys.exit(1 if failed else 0)
