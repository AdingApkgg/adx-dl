# dash

Admin dashboard for the AstroDX site repo: a React Router 8 SPA served by a
Hono process, gated by Cloudflare Access, backed by a GitHub App that can
read and write `AdingApkgg/adx-dl`.

## Content editing

dash edits three of the site's copy modules — community links, donate methods,
friend links — through a structured form instead of hand-editing JSON on
github.com. The design spans three workspaces, so the reasoning lives here
rather than in any one of them. Per-decision rationale is in comments next to
the code it explains; this section is the thread connecting them.

**Why the data left TypeScript.** The arrays live in `apps/web/content/*.json`;
the modules in `apps/web/src/lib/` import them and re-export with `satisfies`.
Only data moved — cross-module constants (`QQ_COMMUNITY`,
`ASTRODX_APP_REPOSITORY`, …) and every explanatory comment stayed in
TypeScript. `satisfies` is not decoration: it is the only static constraint
between the JSON and the types, so a missing `ja` field fails `tsc`. Replacing
it with a `: Type[]` annotation turns that check into a downcast and the
guarantee silently vanishes.

**Why a separate package.** `packages/content-schema` holds the validator and
the registry of editable files. It has three consumers — dash's form, dash's
server (the client-side check can be bypassed by posting to the API directly),
and `apps/web`'s test suite — and they live in different workspaces, so a
validator under `apps/web/` could not have been shared without dash depending
on the whole Next app.

**Why edits are batched.** Edits accumulate in the browser's `localStorage`,
and submitting the batch creates **one** commit on the repository's default
branch via the Git Data API (blob → tree → commit → update ref); the
`contents` API cannot write more than one file per call. A successful response
clears only submitted drafts that are still unchanged in storage, preserving
new files and edits staged while the request was pending.

**What submitting does.** Content commits trigger **Web check**
(catalog → enrich → lint/typecheck/tests → build). They do not deploy any
site. Publishing is manual: run **build-inote-pages** on the source
repository's `main` (it builds all nine language bundles from one catalog
snapshot), then run each `inote-<locale>` repository's **deploy-pages**
workflow with `deploy=true`; see `scripts/ci/inote-pages/README.md`. Nothing
is scheduled, so unshipped commits on `main` stay unpublished until someone
does this.

**Why the lock has two layers.** Nothing in the Git Data API validates a blob
sha, so the server re-reads each staged file's sha before building the tree and
refuses with a 409 naming the offending files. `updateRef` then runs with
`force: false` to catch the few hundred milliseconds between that check and the
commit. Neither layer is redundant: without the first, a concurrent edit to an
unrelated file produces a confusing failure; without the second there is a
TOCTOU window.

**Deliberately not done.** Reordering uses up/down buttons rather than
drag-and-drop (keyboard-reachable, no new dependency, longest list is ten
entries). There is no PR panel — github.com does that better. The endpoint can
only edit files that already exist: adding a row to `CONTENT_FILES` is not
enough, the JSON has to be committed first.

**Traps worth knowing before changing this code.** Each of these was a real
defect caught in review, not a hypothetical:

- Validation errors are addressed by path (`links[0].name.ja`) and the form
  indexes them by that exact string. The *server* prefixes each message with
  the file's title when several files are committed at once — feeding that copy
  to `errorsByPath` makes every error silently fail to render.
- `apps/web/src/lib/content-json.test.ts` checks the shared schema, locale
  list, editable-file registration, and canonical JSON formatting. URLs and
  rows remain editable: changing, removing, or reordering valid entries must
  not be rejected by CI-only requirements to preserve old URL literals.
- A draft's `baseSha` is fixed when the draft is created and must not be
  refreshed on re-stage. A blob sha only changes when the file's content
  changes, so a mismatch *is* the concurrent-edit case the first lock exists to
  catch — refreshing it silently reverts whoever edited in the meantime.
- The JSON files are stored exactly as the publish endpoint serialises them
  (`JSON.stringify(data, null, 2)` plus a trailing newline), pinned by a test.
  Change the serialiser and the three files have to be regenerated, or the next
  publish produces a whole-file whitespace diff.
- State derived from the route's `:key` parameter does not reset on its own —
  React Router reuses the component when only a path parameter changes. Either
  give the component a `key` that includes the file key, or make the state
  carry its own scope. Clearing it in an effect is the version that gets
  forgotten.

## Local development

Run these from `apps/dash` (in two terminals):

```bash
bun run dev    # Vite dev server on :5273, proxies /api/* to :3000
bun run start  # Hono server on :3000 (reads apps/dash/.env)
```

Open `http://localhost:5273`. `bun run check` runs lint, route type generation,
`tsc --noEmit`, and the test suite (`bun test`); it should pass before every commit.

## Environment variables

Copy `.env.example` to `.env` and fill in:

| Variable | Meaning |
| --- | --- |
| `CF_ACCESS_TEAM_DOMAIN` | **Confirmed:** `https://saop-pages.cloudflareaccess.com`. This is the real team domain — verified against this Mac's local Access cache (`~/.cloudflared/saop-pages.cloudflareaccess.com-jwks`), not a placeholder. No trailing slash. Used to build the JWKS URL and validate the JWT `iss` claim. |
| `CF_ACCESS_AUD` | **Confirmed, deployed.** The Access application's Application Audience (AUD) Tag, generated when the Access application was created in the Zero Trust dashboard. It is now set in `apps/dash/.env` on g510 — verified by observing the JWKS `kid` in the login redirect from an unauthenticated request, which matches this value exactly. |
| `DASH_PUBLIC_ORIGIN` | **Required, no default.** The origin the browser actually sends (`https://adxdls-dash.saop.cc` for this deployment, no trailing slash). Passed to `hono/csrf`'s `origin` option to reject cross-origin writes (see Finding I-2). Must be set explicitly: this process sits behind `cloudflared`, so the origin Hono would otherwise derive from the incoming request is the tunnel's local address (`http://localhost:12702`), not the public domain the browser sends — the two never match, so there is no safe default to fall back to. `parseEnv` throws if it's unset, the same fail-fast treatment as the other required variables: a container that starts up looking healthy with this protection silently disabled is worse than one that refuses to start. **This means an existing deployment's `.env` on g510 must be updated with this variable before/when this change ships, or the container will fail to start.** |
| `GITHUB_APP_ID` | `5020220` — the AstroDX dash GitHub App. |
| `GITHUB_APP_PRIVATE_KEY` | The App's private key (PEM). Write it as a single line with literal `\n` in place of newlines; `env.ts` unescapes them. |
| `GITHUB_APP_INSTALLATION_ID` | `163475623` — the installation on `AdingApkgg/adx-dl`. |
| `GITHUB_REPO_OWNER` / `GITHUB_REPO_NAME` | `AdingApkgg` / `adx-dl`. |
| `PORT` | Optional, defaults to `3000`. This is the port the Hono process itself listens on *inside* the container (or locally) — not the host-published port on g510, which is 12702 (see "Deployment on g510" below). |
| `DASH_CLIENT_ROOT` | Optional, defaults to `./build/client`. Where the Hono server serves the built SPA from. |

The GitHub App has Contents RW, Actions RW, Pull requests RW, and Metadata R
on `AdingApkgg/adx-dl`, and no webhook configured — the design polls the
GitHub API rather than receiving events.

## Container image

`Dockerfile` builds in two stages:

- **builder** (`oven/bun:1.4.2`): installs the full workspace (the lockfile
  lives at the repo root, so the build context is the repo root, not
  `apps/dash` — see `compose.yaml`'s `context: ../..`), then runs
  `bun run build` (the SPA, via `react-router build`) and
  `bun run build:server` (bundles `src/server/main.ts` into a single
  `dist/server.js` with `bun build --target=bun`).
- **runner** (`oven/bun:1.4.2-slim`): copies only `dist/server.js` and
  `build/client` out of the builder — no `node_modules`. The bundle is
  ~0.40 MB and runs standalone.

## Deployment on g510

The container runs on the home server **g510** (Arch Linux, hostname `arch`,
LAN `192.168.1.3`), reached over SSH through its own Cloudflare Access
tunnel:

```bash
ssh -o ProxyCommand='/opt/homebrew/bin/cloudflared access ssh --hostname ssh-g510.saop.cc' i@ssh-g510.saop.cc
```

g510 already runs two token-based (remotely-managed) `cloudflared` tunnels
as templated systemd units (`cloudflared@<uuid>.service`); their ingress
rules live in the Cloudflare dashboard, not in a local `config.yml`. dash
reuses one of those tunnels rather than running its own `cloudflared`
container: a Public Hostname entry in the Cloudflare dashboard should
point at **`http://localhost:12702`** on the host. That entry is created by
hand in the Zero Trust console (Access → Applications → the dash
application → its tunnel's Public Hostname) — it is not part of anything
this repo runs.

The deployed public hostname is **`adxdls-dash.saop.cc`**.

**Caution — stick to one subdomain level.** An earlier attempt used a
three-level subdomain (e.g. `dash.adx.saop.cc`-shaped). It failed TLS,
because Cloudflare's Universal SSL certificate on this zone covers only
`saop.cc` and `*.saop.cc` — exactly one level of subdomain, not two. Any
new Public Hostname for this project (or a future one) must be a direct
`*.saop.cc` name, or it needs its own certificate arranged first.

The container listens on port **3000 inside the container** — that part
never changes, and the healthcheck (which runs inside the container) still
targets `127.0.0.1:3000`. Only the *published* host-side port is different:
`compose.yaml` binds it as `127.0.0.1:12702:3000`, i.e. host port 12702
forwards to the container's port 3000. See the comment in that file for why
the bind must stay `127.0.0.1`-scoped — publishing on `0.0.0.0` (or a bare
`12702:3000`, which docker treats the same way) would be a security hole
(LAN-wide access to a repo-write-credentialed backend).

Port 12702 is confirmed free on g510; it doesn't collide with nginx
(80/443), the chart vhost (12701), or the pageview counter (12700). It sits
in the same range as those other AstroDX services. Port 3000 is
deliberately not published on the host at all. The compose project is
named `astrodx-dash` to keep it independent of those other services.

### First deploy / updating

From `apps/dash` on g510:

```bash
git pull && docker compose up -d --build
docker compose ps
docker compose logs --tail=50
```

Expect the container to reach `running (healthy)` and the log line
`dash listening on :3000 (repo AdingApkgg/adx-dl)`.

**Before pulling the commit that introduces `DASH_PUBLIC_ORIGIN`** (Finding
I-2's csrf protection), add it to `apps/dash/.env` on g510 —
`DASH_PUBLIC_ORIGIN=https://adxdls-dash.saop.cc` — first. It's a required
variable with no default; `docker compose up -d --build` will build fine
but the container will exit immediately (`环境变量有问题：- DASH_PUBLIC_ORIGIN
未设置`) without it.

**The clone on g510 is a sparse, partial checkout, not a full clone.** It
was created with `--filter=blob:none --sparse`, limited to the paths the
Docker build actually needs, with a repo-local proxy configured. A full
clone of the whole repository over that link runs at a few KB/s and is not
practical. If this is ever set up again on a fresh machine, replicate the
sparse + partial + proxy setup rather than doing a plain `git clone` —
plan for that up front, since converting a full clone into a sparse one
after the fact is more work than starting sparse.

Include **`packages/content-schema`** in the sparse paths before building:
Dash imports its source for both the SPA and server bundle. For an existing
sparse checkout, run `git sparse-checkout add packages/content-schema`.
The Dockerfile's explicit manifest whitelist also needs
`apps/community/package.json`, even though Dash does not bundle community
sources. Keep all listed workspace manifests and `patches/` available for the
root frozen install; do not replace the secret-excluding COPY whitelist with
whole-workspace copies.

### Mandatory post-change smoke checklist

Run this after **any** change to auth, deployment config, or the
workflows. It is not optional — the first item is the one thing standing
between any process on g510 and a backend that can write to the
repository, so if it fails, stop and fix it before checking anything else.
Below each step is the result it actually produced the one time this was
run end-to-end against the live deployment (commit `3c6c5db`,
2026-09-22) — treat a different result as a regression, not as "probably
fine."

1. **Host-direct 403 check (leads the list; most important step).** On
   g510 itself, not through the tunnel:

   ```bash
   curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:12702/api/me
   curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:12702/api/runs
   curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:12702/api/events
   ```

   Expected: **403** for all three, every time. `compose.yaml` binds the
   container's port on the host (`127.0.0.1:12702`); Cloudflare Access
   normally sits in front of the tunnel, but once a port is exposed on the
   host at all, the JWT check inside the app is the *only* thing standing
   between any process on g510 and a backend that can write to the
   repository. `/api/events` (the SSE stream) must also 403 and must not
   hang — the auth denial has to short-circuit before streaming starts.
   Actually observed: all three returned 403, and `/api/events` did not
   hang.

2. **Healthcheck endpoint stays open:**

   ```bash
   curl -s http://127.0.0.1:12702/api/ping
   ```

   Expected: `{"ok":true}` — it's registered before the Access middleware
   on purpose, since it's also the container healthcheck target (hit
   internally at `127.0.0.1:3000`). Actually observed: `{"ok":true}`.

3. **LAN unreachability.** From another machine on the LAN (not g510
   itself):

   ```bash
   curl -s -o /dev/null -w "%{http_code}\n" http://192.168.1.3:12702/api/ping
   ```

   Expected: connection failure / unreachable — the bind is
   `127.0.0.1`-scoped, so nothing off-host should be able to reach the
   port at all. Actually observed: unreachable.

4. **Public, unauthenticated access redirects to Access login.** From any
   browser, not logged in:

   ```
   https://adxdls-dash.saop.cc/
   https://adxdls-dash.saop.cc/api/me
   ```

   Expected: **302** to
   `https://saop-pages.cloudflareaccess.com/cdn-cgi/access/login/adxdls-dash.saop.cc?kid=...`.
   Check that the `kid` query parameter matches `CF_ACCESS_AUD` in the
   deployed `.env` — if it doesn't, the wrong Access application is
   fronting this hostname. Actually observed: 302 to that login page, `kid`
   matched `CF_ACCESS_AUD` exactly.

5. **Logged in, through Cloudflare Access, in a browser:**
   - `/` renders with the correct email and `AdingApkgg/adx-dl`, no
     `repoError`.
   - `/actions` lists runs with status, trigger source and duration,
     matching the GitHub web UI.
   - Click "触发 Dash check" (or any dispatchable workflow). Expected: a
     new run appears in the list **without a manual refresh**, and its
     status advances to completion on its own via the SSE stream.
     Actually observed once end to end: the first click hit a workflow
     that did not yet have a `workflow_dispatch` trigger and returned
     GitHub's 422 verbatim (`{"error":"GitHubRequestError: Workflow does
     not have 'workflow_dispatch' trigger - ..."}`) — that was the correct
     behavior for that state. After `workflow_dispatch` was added and
     merged to `main`, clicking again worked: a new run appeared
     automatically and reached `success` on its own (independently
     confirmed via the API: run `35634055473`,
     `event=workflow_dispatch`, `conclusion=success`).
   - Open a historical failed run, if one exists, and confirm the failed
     step and the tail of its log are visible in the run detail view.

**Known rough edges, not regressions:** the "触发" (trigger) button
renders for every workflow, including GitHub's own
`pages-build-deployment`, which cannot be dispatched — GitHub's
workflow-list API doesn't report whether a workflow accepts
`workflow_dispatch`, so the client can't filter it out in advance. The
422 text is clear enough that this is tolerable. Separately, dispatch
always targets the repository's default branch; the UI has no ref
picker even though `POST /api/workflows/:workflowId/dispatch` accepts
one — a real gap now that the repo uses a `dev` → `main` model,
but not a checklist failure.

**Known unverified item:** `DASH_PUBLIC_ORIGIN` and the `hono/csrf` check it
feeds (Finding I-2) have only been verified with `bun test`'s in-process
`app.request()`, never against the real tunnel. The risk this test suite
cannot rule out: if `cloudflared`, Cloudflare Access, or some proxy in
between rewrites or strips the `Origin` header before it reaches the
container, every real POST from the deployed UI (触发/重跑/取消) would
start failing with 403 even though `DASH_PUBLIC_ORIGIN` is configured
correctly. After the next deploy, click "触发" once and confirm it still
works (202, run appears) before trusting this is fully verified — if it
403s instead, check `docker logs` for a `[api] POST ... -> 403: (no error
message)` line, which confirms it's this check (not accessJwt, which logs
its own distinct `[access-jwt] rejected: ...` line) rejecting the request.

**Main-site workflow policy:** no workflow publishes on push or schedule.
Dashboard-only pushes and content commits do not deploy any site. Content
commits run `web-check.yml`; publishing their public-site changes requires
the manual two-step deploy described above.
