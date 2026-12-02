# Community browser and recovery checks

Community CI runs the app's unit and DOM tests, the focused CAS publication and
cleanup tests with disposable PostgreSQL, and HTTP tests against its built server.
The legacy storage suite (`bun run check` with its fixtures), browser, native
fault, and full recovery scenarios are opt-in diagnostics.
Use disposable fixture data for write scenarios and keep production credentials
outside the fixture.

- The standalone browser suite is `browser.mjs`. It uses the isolated web and workers
  prepared by `run.sh` and a separately installed Playwright/Chromium.
- The restore scenario is `run.sh restore` after `run.sh prepare`. Both require
  the dedicated Linux runner environment described in `run.sh`.
- Optional read-only production browser diagnostics use
  `scripts/remote/community-smoke.sh` with an explicitly provisioned session.
  The production release path performs HTTP probes without browser dependencies.

The offline `verify-native-evidence.py` checker audits private native diagnostic JSONL samples and application tail logs. It requires explicit observation bounds; a finite healthy window without timestamped HTTP readiness, final health, and coverage through intentional shutdown is `incomplete`, never a native acceptance pass. A failed PG probe, missing role/container/cgroup, unhealthy role, observation gap, or application failure before shutdown fails the audit, including errors after the nominal finite window. Keep the collector and PG/application log followers alive until all applications have been explicitly stopped and their tail logs collected.

Its fixture-based regression test runs only on the builder: set `TASK3_RAW_ROOT` to the preserved private diagnostic log directory and run `python3 apps/community/test/acceptance/verify-native-evidence.test.py`. It mutates in-memory copies of real observations, never the original evidence or running services. These tests validate the verifier and do not count as a new application acceptance run.
