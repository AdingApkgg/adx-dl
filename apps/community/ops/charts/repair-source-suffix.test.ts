import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import type { CasChartManifest } from "../../src/server/charts/cas-manifest";
import { publicCasKey, publicCasSourceKey, publicCasSourceMime, publicCasUrl, type PublicCasObject, type PublicCasStore } from "../../src/server/storage/public-cas";
import type { ChartImportSummary } from "../../src/shared/charts";
import { applySourceSuffixRepair, planSourceSuffixRepair, type SourceSuffixRepairRepository, type SourceSuffixSnapshot } from "./repair-source-suffix";

const digest = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const score = Buffer.from("&title=Original\n&artist=Author\n&inote_4=(120){4}1,2,3,4,E\n");
const clone = <T>(value: T): T => structuredClone(value);
type Stored = { bytes: Uint8Array; meta: PublicCasObject };

function fixture(extras: Array<{ path: string; bytes: Uint8Array }> = []) {
  const objects = new Map<string, Stored>();
  const puts: Array<{ key: string; sourcePath?: string; mime: string }> = [];
  const events: string[] = [];
  const gets: string[] = [];
  function seed(key: string, bytes: Uint8Array, mime: string) {
    objects.set(key, { bytes, meta: { key, sha256: digest(bytes), size: bytes.length, mime, url: publicCasUrl(key) } });
  }
  const files = [{ path: "maidata.txt", bytes: score }, ...extras].map(({ path, bytes }) => {
    const sha256 = digest(bytes), key = `${sha256}.bin`;
    seed(key, bytes, "application/octet-stream");
    return { path, sha256, size: bytes.length, key };
  });
  const maidata = { role: "maidata" as const, mime: "text/plain; charset=utf-8", size: score.length, sha256: digest(score), key: publicCasKey(digest(score), "text/plain") };
  seed(maidata.key, score, maidata.mime);
  const manifest: CasChartManifest = { format: 1, sourceSize: 50000, archiveSha256: "a".repeat(64), files, preview: [maidata] };
  const summary: ChartImportSummary = {
    title: "Historical title, not the maidata title", artist: "Historical artist", maidataMd5Base64: "bW9ja19oaXN0b3JpY19oYXNoIQ==",
    difficulties: [{ difficulty: 4, level: "12+", designer: "Keep", noteCount: 99, durationMs: 98765, previewSupported: false }],
    warnings: [{ code: "AUDIO_MISSING" }, { code: "UNKNOWN_LEGACY", line: 17 }, { code: "ASSET_NOT_PREVIEWED" }], audio: null, hasCover: true,
  };
  const before: SourceSuffixSnapshot = { chartId: "chart-15", versionId: "version-15", chartDeletedAt: null, versionDeletedAt: null, casManifest: manifest, summary };
  // Opaque metadata is backed up and preserved too; adapters must never write it.
  Object.assign(before, { author: "author", revision: 8, publication: { title: "Public title" }, permissions: ["private"], currentVersionId: "newer-version" });
  let row: SourceSuffixSnapshot | null = clone(before), updates = 0, transactions = 0;
  let pins = new Set<string>();
  let beforeLock: (() => void) | undefined, beforeSave: (() => Promise<void>) | undefined;
  const repository: SourceSuffixRepairRepository = {
    async withLockedVersion(identity, run) {
      transactions++;
      beforeLock?.();
      expect(identity).toEqual({ chartId: before.chartId, versionId: before.versionId });
      events.push("lock");
      let stagedRow = clone(row), stagedUpdates = 0;
      const stagedPins = new Set(pins);
      const result = await run({ snapshot: clone(row), async update(patch) {
        expect(Object.keys(patch).sort()).toEqual(["casManifest", "summary"]);
        if (!stagedRow) throw new Error("missing row");
        // Model the production adapter contract: transactional hash check, pin, then refs.
        events.push("tx-digests");
        for (const file of stagedRow.casManifest!.files) {
          if (file.key && patch.casManifest.files.find(next => next.path === file.path)?.key !== file.key) stagedPins.add(file.key);
        }
        events.push("pin");
        await beforeSave?.();
        stagedRow = { ...stagedRow, ...clone(patch) };
        stagedUpdates++;
        events.push("update");
      } });
      row = stagedRow;
      pins = stagedPins;
      updates += stagedUpdates;
      return result;
    },
  };
  const store: PublicCasStore = {
    async head({ key }) { return clone(objects.get(key)?.meta ?? null); },
    async get({ key }) {
      gets.push(key);
      const entry = objects.get(key);
      if (!entry) throw new Error("OBJECT_MISSING");
      return { ...clone(entry.meta), body: new Blob([new Uint8Array(entry.bytes)]).stream() };
    },
    async put({ body, sha256, mime, sourcePath }) {
      const key = sourcePath === undefined ? publicCasKey(sha256, mime) : publicCasSourceKey(sha256, sourcePath);
      expect(digest(new Uint8Array(await body.arrayBuffer()))).toBe(sha256);
      if (objects.has(key)) throw new Error("OVERWRITE_FORBIDDEN");
      events.push("put");
      puts.push({ key, sourcePath, mime });
      seed(key, new Uint8Array(await body.arrayBuffer()), mime);
      return clone(objects.get(key)!.meta);
    },
    async remove() { throw new Error("DELETE_FORBIDDEN"); },
  };
  const backups: Array<{ planHash: string; beforeJson: string; planJson: string }> = [];
  const backup = async (value: typeof backups[number]) => { events.push("backup"); backups.push(clone(value)); };
  const allowDigests = async (_digests: string[]) => { events.push("digests"); };
  return { before, store, objects, seed, puts, gets, events, repository, backup, backups, allowDigests,
    row: () => row, updates: () => updates, transactions: () => transactions, pins: () => pins,
    setRow(value: SourceSuffixSnapshot | null) { row = value; },
    onLock(value: () => void) { beforeLock = value; },
    onSave(value: () => Promise<void>) { beforeSave = value; },
  };
}
const flacBytes = async () => new Uint8Array(await Bun.file(new URL("../../test/fixtures/silence.flac", import.meta.url)).arrayBuffer());

async function planned(f: ReturnType<typeof fixture>) {
  const plan = await planSourceSuffixRepair(f.before, { store: f.store });
  if (!plan) throw new Error("Expected plan");
  return plan;
}

describe("historical CAS source suffix repair", () => {
  test("plans read-only and restores FLAC audio without regenerating historical summary or cover", async () => {
    const f = fixture([{ path: "track.FLAC", bytes: await flacBytes() }]);
    const before = clone(f.before), plan = await planned(f);
    expect(f.puts).toHaveLength(0);
    expect(f.transactions()).toBe(0);
    expect(f.before).toEqual(before);
    const audio = before.casManifest!.files[1];
    expect(plan.after.casManifest!.files[1]).toEqual({ ...audio, key: `${audio.sha256}.flac` });
    expect(plan.after.casManifest!.preview).toEqual([...before.casManifest!.preview, {
      role: "audio", key: `${audio.sha256}.flac`, sha256: audio.sha256, size: audio.size, mime: "audio/flac",
    }]);
    expect(plan.after.summary).toEqual({ ...before.summary, audio: { mime: "audio/flac", size: audio.size }, warnings: before.summary.warnings.filter(w => w.code !== "AUDIO_MISSING") });
    const result = await applySourceSuffixRepair(plan, f);
    expect(result.status).toBe("applied");
    expect(result.planHash).toBe(plan.planHash);
    expect(result.previous).toEqual(before);
    expect(result.next).toEqual(plan.after);
    expect(f.row()).toEqual(plan.after);
    expect(f.updates()).toBe(1);
    expect(JSON.parse(f.backups[0].beforeJson)).toEqual(before);
    expect(JSON.parse(f.backups[0].planJson)).toEqual(plan);
    expect(f.events.indexOf("backup")).toBeLessThan(f.events.indexOf("put"));
    expect(f.events.lastIndexOf("put")).toBeLessThan(f.events.indexOf("lock"));
    expect(f.puts.find(put => put.sourcePath === "track.FLAC")?.mime).toBe("audio/flac");
    for (const file of before.casManifest!.files) expect(f.objects.has(file.key!)).toBe(true);
    const withoutChanges = clone(f.row()!);
    withoutChanges.casManifest = before.casManifest;
    withoutChanges.summary = before.summary;
    expect(withoutChanges).toEqual(before);
  });

  test("preserves loose-source archive evidence", async () => {
    const f = fixture([{ path: "track.flac", bytes: await flacBytes() }]);
    f.before.casManifest!.sourceKind = "loose";
    f.before.casManifest!.sourceSize = f.before.casManifest!.files.reduce((n, file) => n + file.size, 0);
    f.setRow(clone(f.before));
    const plan = await planned(f);
    await applySourceSuffixRepair(plan, f);
    expect(f.row()!.casManifest).toMatchObject({ sourceKind: "loose", sourceSize: f.before.casManifest!.sourceSize, archiveSha256: f.before.casManifest!.archiveSha256 });
  });

  test("copies PNG, JSON, ini with canonical MIME; same bytes with different suffixes remain separate", async () => {
    const bytes = Buffer.from("identical source bytes");
    const f = fixture(["bg.PNG", "meta.JSON", "config.ini"].map(path => ({ path, bytes })));
    const plan = await planned(f);
    await applySourceSuffixRepair(plan, f);
    for (const path of ["bg.PNG", "meta.JSON", "config.ini"]) {
      expect(f.puts).toContainEqual({ key: publicCasSourceKey(digest(bytes), path), sourcePath: path, mime: publicCasSourceMime(path) });
    }
    expect(new Set(f.row()!.casManifest!.files.slice(1).map(file => file.key)).size).toBe(3);
    expect(f.row()!.casManifest!.preview).toEqual(f.before.casManifest!.preview);
    expect(f.row()!.summary).toEqual(f.before.summary);
  });

  test("keeps true bin, extensionless, unsafe and empty sources untouched", async () => {
    const f = fixture(["true.bin", "extensionless", "bad.unsafe-suffix", "bad.abcdefghijklmnopq", ".dotfile"].map(path => ({ path, bytes: Buffer.from(path) })));
    f.before.casManifest!.files.push({ path: "empty.json", size: 0, key: null, sha256: digest("") });
    f.setRow(clone(f.before));
    const plan = await planned(f);
    expect(plan.after.casManifest!.files.slice(1)).toEqual(f.before.casManifest!.files.slice(1));
    expect(plan.copies.map(copy => copy.sourcePath)).toEqual(["maidata.txt"]);
    await applySourceSuffixRepair(plan, f);
    expect(f.puts).toHaveLength(0); // Canonical maidata destination already existed.
  });

  test("returns no plan for deleted charts, deleted versions, non-CAS and already-repaired sources", async () => {
    for (const patch of [{ chartDeletedAt: "2026-12-01" }, { versionDeletedAt: "2026-12-01" }, { casManifest: null }]) {
      const f = fixture();
      expect(await planSourceSuffixRepair({ ...f.before, ...patch }, { store: f.store })).toBeNull();
      expect(f.gets).toHaveLength(0);
    }
    const f = fixture();
    f.before.casManifest!.files[0].key = f.before.casManifest!.preview[0].key;
    expect(await planSourceSuffixRepair(f.before, { store: f.store })).toBeNull();
  });

  test("reuses verified destinations and never PUTs or deletes an existing object", async () => {
    const bytes = Buffer.from("{\"ok\":true}"), f = fixture([{ path: "config.json", bytes }]);
    const key = publicCasSourceKey(digest(bytes), "config.json");
    f.seed(key, bytes, "application/json");
    const plan = await planned(f);
    await applySourceSuffixRepair(plan, f);
    expect(f.puts).toHaveLength(0);
    expect(f.gets).toContain(key);
    expect(f.objects.has(`${digest(bytes)}.bin`)).toBe(true);
  });

  test("fails closed on invalid FLAC without writes, backups or database calls", async () => {
    const f = fixture([{ path: "track.flac", bytes: Buffer.from("fLaC not actually FLAC") }]);
    await expect(planned(f)).rejects.toThrow();
    expect(f.puts).toHaveLength(0);
    expect(f.backups).toHaveLength(0);
    expect(f.transactions()).toBe(0);
  });

  test("fails closed on missing source, wrong source bytes, fake source MIME and bad destination metadata/bytes", async () => {
    for (const corrupt of ["missing", "source-bytes", "source-mime", "destination-bytes", "destination-mime", "destination-size"]) {
      const bytes = Buffer.from("{\"ok\":true}"), f = fixture([{ path: "config.json", bytes }]);
      const source = f.before.casManifest!.files[1].key!, destination = publicCasSourceKey(digest(bytes), "config.json");
      if (corrupt === "missing") f.objects.delete(source);
      if (corrupt === "source-bytes") f.objects.get(source)!.bytes = Buffer.alloc(bytes.length, 1);
      if (corrupt === "source-mime") f.objects.get(source)!.meta.mime = "audio/flac";
      if (corrupt.startsWith("destination")) {
        f.seed(destination, bytes, "application/json");
        if (corrupt === "destination-bytes") f.objects.get(destination)!.bytes = Buffer.alloc(bytes.length, 1);
        if (corrupt === "destination-mime") f.objects.get(destination)!.meta.mime = "text/html";
        if (corrupt === "destination-size") f.objects.get(destination)!.meta.size++;
      }
      await expect(planned(f)).rejects.toThrow();
      expect(f.puts).toHaveLength(0);
      expect(f.transactions()).toBe(0);
    }
  });

  test("rechecks bytes and MIME on apply rather than trusting an approved plan or returned PUT metadata", async () => {
    const bytes = Buffer.from("{}"), f = fixture([{ path: "config.json", bytes }]), plan = await planned(f);
    f.objects.get(f.before.casManifest!.files[1].key!)!.bytes = Buffer.from("[]");
    await expect(applySourceSuffixRepair(plan, f)).rejects.toThrow();
    expect(f.updates()).toBe(0);
    expect(f.backups).toHaveLength(0);
    const other = fixture([{ path: "config.json", bytes }]), otherPlan = await planned(other);
    const realPut = other.store.put;
    other.store.put = async input => {
      const result = await realPut(input);
      other.objects.get(result.key)!.bytes = Buffer.from("[]");
      return result;
    };
    await expect(applySourceSuffixRepair(otherPlan, other)).rejects.toThrow();
    expect(other.updates()).toBe(0);
  });

  test("backup failure (or absent callback) prevents all mutation", async () => {
    const f = fixture([{ path: "config.ini", bytes: Buffer.from("a=b") }]), plan = await planned(f);
    await expect(applySourceSuffixRepair(plan, { ...f, backup: async () => { throw new Error("BACKUP_FAILED"); } })).rejects.toThrow("BACKUP_FAILED");
    expect(f.puts).toHaveLength(0);
    expect(f.updates()).toBe(0);
    expect(f.transactions()).toBe(0);
    // Runtime callers may be plain JS; a required TypeScript field is not sufficient.
    await expect(applySourceSuffixRepair(plan, { ...f, backup: undefined! })).rejects.toThrow();
    expect(f.puts).toHaveLength(0);
  });

  test("locks and rejects changed manifest, summary, identity or live status after objects become ready", async () => {
    for (const change of ["manifest", "summary", "chart-deleted", "version-deleted", "chart-id", "version-id", "missing"]) {
      const f = fixture([{ path: "config.ini", bytes: Buffer.from("a=b") }]), plan = await planned(f);
      const concurrent = clone(f.before);
      if (change === "manifest") concurrent.casManifest!.archiveSha256 = "b".repeat(64);
      if (change === "summary") concurrent.summary.title = "Concurrent edit";
      if (change === "chart-deleted") concurrent.chartDeletedAt = "2026-12-10";
      if (change === "version-deleted") concurrent.versionDeletedAt = "2026-12-10";
      if (change === "chart-id") concurrent.chartId = "other-chart";
      if (change === "version-id") concurrent.versionId = "other-version";
      f.onLock(() => f.setRow(change === "missing" ? null : concurrent));
      await expect(applySourceSuffixRepair(plan, f)).rejects.toThrow("SOURCE_SUFFIX_REPAIR_STALE");
      expect(f.updates()).toBe(0);
      expect(f.row()).toEqual(change === "missing" ? null : concurrent);
    }
  });

  test("exact already-after is idempotent, but partial/edited after is stale", async () => {
    const f = fixture([{ path: "track.flac", bytes: await flacBytes() }]), plan = await planned(f);
    await applySourceSuffixRepair(plan, f);
    const count = f.puts.length;
    expect((await applySourceSuffixRepair(plan, f)).status).toBe("already-applied");
    expect(f.updates()).toBe(1);
    expect(f.puts).toHaveLength(count);
    const edited = clone(f.row()!);
    edited.summary.warnings.push({ code: "CONCURRENT" });
    f.setRow(edited);
    await expect(applySourceSuffixRepair(plan, f)).rejects.toThrow("SOURCE_SUFFIX_REPAIR_STALE");
    expect(f.updates()).toBe(1);
  });

  test("does not replace mismatched or half-present existing audio", async () => {
    for (const mismatch of ["summary-only", "preview-only", "size", "mime", "hash"]) {
      const bytes = await flacBytes(), f = fixture([{ path: "track.flac", bytes }]);
      const audio = { role: "audio" as const, key: `${digest(bytes)}.flac`, sha256: digest(bytes), size: bytes.length, mime: "audio/flac" };
      f.seed(audio.key, bytes, audio.mime);
      if (mismatch !== "summary-only") f.before.casManifest!.preview.push(audio);
      if (mismatch !== "preview-only") f.before.summary.audio = { size: bytes.length, mime: "audio/flac" };
      if (mismatch === "size") f.before.summary.audio!.size++;
      if (mismatch === "mime") f.before.summary.audio!.mime = "audio/mpeg";
      if (mismatch === "hash") {
        audio.sha256 = "c".repeat(64);
        audio.key = `${audio.sha256}.flac`;
      }
      await expect(planned(f)).rejects.toThrow();
      expect(f.puts).toHaveLength(0);
    }
  });

  test("preserves valid existing audio, including historical warnings", async () => {
    const bytes = await flacBytes(), f = fixture([{ path: "track.flac", bytes }]);
    const audio = { role: "audio" as const, key: `${digest(bytes)}.flac`, sha256: digest(bytes), size: bytes.length, mime: "audio/flac" };
    f.seed(audio.key, bytes, audio.mime);
    f.before.casManifest!.preview.push(audio);
    f.before.summary.audio = { size: bytes.length, mime: "audio/flac" };
    f.setRow(clone(f.before));
    const plan = await planned(f);
    expect(plan.after.summary).toEqual(f.before.summary);
    expect(plan.after.casManifest!.preview).toEqual(f.before.casManifest!.preview);
    await applySourceSuffixRepair(plan, f);
    expect(f.updates()).toBe(1);
  });

  test("does not download structurally consistent unchanged audio during unrelated suffix repair", async () => {
    const bytes = await flacBytes(), f = fixture([{ path: "track.flac", bytes }, { path: "config.ini", bytes: Buffer.from("a=b") }]);
    const audio = { role: "audio" as const, key: `${digest(bytes)}.flac`, sha256: digest(bytes), size: bytes.length, mime: "audio/flac" };
    f.before.casManifest!.files[1].key = audio.key;
    f.before.casManifest!.preview.push(audio);
    f.before.summary.audio = { mime: audio.mime, size: audio.size };
    f.setRow(clone(f.before));
    // Deliberately unavailable: this scoped operation must not inspect unrelated bytes.
    f.objects.delete(`${digest(bytes)}.bin`);
    const plan = await planned(f);
    await applySourceSuffixRepair(plan, f);
    expect(f.gets).not.toContain(audio.key);
    expect(f.gets).not.toContain(`${digest(bytes)}.bin`);
    expect(f.row()!.summary).toEqual(f.before.summary);
  });

  test("supports missing preview repair even when source suffix is already correct", async () => {
    const bytes = await flacBytes(), f = fixture([{ path: "track.flac", bytes }]);
    for (const file of f.before.casManifest!.files) {
      file.key = publicCasSourceKey(file.sha256, file.path);
      f.seed(file.key, file.path === "maidata.txt" ? score : bytes, publicCasSourceMime(file.path));
    }
    f.setRow(clone(f.before));
    const plan = await planned(f);
    expect(plan.copies).toHaveLength(0);
    await applySourceSuffixRepair(plan, f);
    expect(f.row()!.summary.audio?.mime).toBe("audio/flac");
  });

  test("rejects tampered plans, including correctly rehashed unrelated changes", async () => {
    for (const rehash of [false, true]) {
      const f = fixture(), plan = await planned(f);
      plan.after.summary.title = "Do not allow unrelated edits";
      if (rehash) {
        const { planHash: _oldHash, ...payload } = plan;
        const stable = JSON.stringify(payload, (_key, value) => value && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : value);
        plan.planHash = digest(stable);
      }
      await expect(applySourceSuffixRepair(plan, f)).rejects.toThrow("SOURCE_SUFFIX_REPAIR_PLAN_MISMATCH");
      expect(f.updates()).toBe(0);
      expect(f.backups).toHaveLength(0);
    }
  });

  test("exposes all digests and rejects blocked content before backup or object writes", async () => {
    const f = fixture([{ path: "config.ini", bytes: Buffer.from("a=b") }]), plan = await planned(f);
    expect(plan.digests).toEqual([...new Set([f.before.casManifest!.archiveSha256, ...f.before.casManifest!.files.map(file => file.sha256), ...plan.after.casManifest!.preview.map(asset => asset.sha256)])].sort());
    await expect(applySourceSuffixRepair(plan, { ...f, allowDigests: async digests => {
      expect(digests).toEqual(plan.digests);
      throw new Error("CHART_DIGEST_BLOCKED");
    } })).rejects.toThrow("CHART_DIGEST_BLOCKED");
    expect(f.puts).toHaveLength(0);
    expect(f.backups).toHaveLength(0);
    expect(f.transactions()).toBe(0);
  });

  test("never renders cover or replaces unrelated warnings when adding audio", async () => {
    const f = fixture([{ path: "track.flac", bytes: await flacBytes() }, { path: "bg.png", bytes: Buffer.from("Opaque historical cover source") }]);
    const bytes = Buffer.from("Opaque historical thumbnail"), sha256 = digest(bytes);
    const cover = { role: "cover" as const, key: publicCasKey(sha256, "image/jpeg"), sha256, size: bytes.length, mime: "image/jpeg" };
    f.seed(cover.key, bytes, cover.mime);
    f.before.casManifest!.preview.push(cover);
    f.setRow(clone(f.before));
    const plan = await planned(f);
    await applySourceSuffixRepair(plan, f);
    expect(f.row()!.casManifest!.preview.find(asset => asset.role === "cover")).toEqual(cover);
    expect(f.row()!.summary.hasCover).toBe(true);
    expect(f.row()!.summary.maidataMd5Base64).toBe(f.before.summary.maidataMd5Base64);
  });

  test("deduplicates shared same-suffix destinations without losing either source path", async () => {
    const bytes = Buffer.from("{}"), f = fixture([{ path: "first.json", bytes }, { path: "second.json", bytes }]);
    const plan = await planned(f);
    await applySourceSuffixRepair(plan, f);
    expect(f.puts).toHaveLength(1);
    expect(f.row()!.casManifest!.files.slice(1)).toEqual(f.before.casManifest!.files.slice(1).map(file => ({ ...file, key: `${file.sha256}.json` })));
  });

  test("reuses destinations appearing after approval, but rejects corrupt late arrivals", async () => {
    for (const corrupt of [false, true]) {
      const bytes = Buffer.from("{}"), f = fixture([{ path: "config.json", bytes }]), plan = await planned(f);
      const key = publicCasSourceKey(digest(bytes), "config.json");
      const backup = async (input: Parameters<typeof f.backup>[0]) => {
        await f.backup(input);
        f.seed(key, bytes, "application/json");
        if (corrupt) f.objects.get(key)!.bytes = Buffer.from("[]");
      };
      if (corrupt) {
        await expect(applySourceSuffixRepair(plan, { ...f, backup })).rejects.toThrow();
        expect(f.updates()).toBe(0);
      } else {
        await applySourceSuffixRepair(plan, { ...f, backup });
        expect(f.updates()).toBe(1);
      }
      expect(f.puts).toHaveLength(0);
    }
  });

  test("repository adapter pins only migrated originals before reference updates, atomically", async () => {
    const extras = [{ path: "config.json", bytes: Buffer.from("{}") }, { path: "true.bin", bytes: Buffer.from("preserve but do not pin") }];
    const f = fixture(extras), plan = await planned(f);
    await applySourceSuffixRepair(plan, f);
    expect([...f.pins()].sort()).toEqual([...new Set(plan.copies.map(copy => copy.sourceKey))].sort());
    expect(f.pins().has(f.before.casManifest!.files[2].key!)).toBe(false);
    expect(f.events.indexOf("digests")).toBeLessThan(f.events.indexOf("backup"));
    expect(f.events.indexOf("lock")).toBeLessThan(f.events.indexOf("tx-digests"));
    expect(f.events.indexOf("tx-digests")).toBeLessThan(f.events.indexOf("pin"));
    expect(f.events.indexOf("pin")).toBeLessThan(f.events.indexOf("update"));
    const failed = fixture(extras), failedPlan = await planned(failed);
    failed.onSave(async () => { throw new Error("SAVE_FAILED"); });
    await expect(applySourceSuffixRepair(failedPlan, failed)).rejects.toThrow("SAVE_FAILED");
    expect(failed.pins().size).toBe(0);
    expect(failed.updates()).toBe(0);
    expect(failed.row()).toEqual(failed.before);
    // Created objects are intentionally retained; repair never attempts compensating deletion.
    expect(failed.puts.length).toBeGreaterThan(0);
    for (const file of failed.before.casManifest!.files) expect(failed.objects.has(file.key!)).toBe(true);
  });

  test("tolerates JSONB property reordering but treats edited metadata and partial repairs as stale", async () => {
    const f = fixture(), plan = await planned(f);
    const reversed = Object.fromEntries(Object.entries(f.before).reverse()) as SourceSuffixSnapshot;
    reversed.summary = Object.fromEntries(Object.entries(reversed.summary).reverse()) as ChartImportSummary;
    f.setRow(reversed);
    await applySourceSuffixRepair(plan, f);
    expect(f.updates()).toBe(1);
    const edited = clone(f.row()!);
    Object.assign(edited, { revision: 9 });
    f.setRow(edited);
    await expect(applySourceSuffixRepair(plan, f)).rejects.toThrow("SOURCE_SUFFIX_REPAIR_STALE");
    expect(f.updates()).toBe(1);
    const partial = fixture([{ path: "track.flac", bytes: await flacBytes() }]), partialPlan = await planned(partial);
    const half = clone(partial.before);
    half.casManifest = partialPlan.after.casManifest;
    partial.setRow(half);
    await expect(applySourceSuffixRepair(partialPlan, partial)).rejects.toThrow("SOURCE_SUFFIX_REPAIR_STALE");
    expect(partial.updates()).toBe(0);
  });
});
