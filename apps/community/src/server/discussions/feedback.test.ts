import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { eq, inArray, sql } from "drizzle-orm";
import { initializeJournal, exportJournal } from "../../../ops/backup/journal";
import { cleanupStorageFixture } from "../../../test/storage/fixture";
import { followingChartFiles } from "../../../test/storage/following-fixture";
import { readyContext, readyOwner } from "../../../test/storage/ready-file";
import { publishChart } from "../charts/publication";
import { appendChartVersion, createChart } from "../charts/service";
import { chartPublications, charts, chartVersions, storageJournalProgress } from "../db/schema";
import { testDatabaseUrl } from "../testing/services";
import { prepareTestQueues } from "../testing/test-boss";
import { resetTestDatabase } from "../testing/test-db";
import { listChartFeedback, updateChartFeedback } from "./feedback";
import { createChartMessage, listChartDiscussion, removeMessage } from "./messages";
import { dispatchDiscussionOutbox, listNotifications, readNotifications } from "./notifications";

let fixture: Awaited<ReturnType<typeof readyContext>>;
let chartFile: ReturnType<typeof followingChartFiles>;
let directory: string;
const owners: string[] = [];
async function account() {
  const id = await readyOwner(fixture.ctx);
  owners.push(id);
  await fixture.ctx.exportChartJournal!();
  return id;
}

beforeAll(async () => {
  await resetTestDatabase();
  await prepareTestQueues();
  fixture = await readyContext();
  chartFile = followingChartFiles(fixture);
  directory = await mkdtemp("/tmp/chart-feedback-journal-");
  const keyFile = `${directory}/key`;
  await writeFile(keyFile, crypto.getRandomValues(new Uint8Array(32)), { mode: 0o600 });
  const journal = { directory: `${directory}/log`, keyFile, databaseUrl: testDatabaseUrl() };
  await fixture.ctx.db.update(storageJournalProgress).set({ exportedSequence: 0, chainHash: null, exportedAt: null }).where(eq(storageJournalProgress.id, "global"));
  await initializeJournal(journal);
  fixture.ctx.exportChartJournal = async () => { await exportJournal(journal); };
}, 30000);

afterAll(async () => {
  if (fixture) {
    const ids = (await fixture.ctx.db.select({ id: charts.id }).from(charts).where(inArray(charts.ownerId, owners))).map(chart => chart.id);
    if (ids.length) {
      await fixture.ctx.db.delete(chartPublications).where(inArray(chartPublications.chartId, ids));
      await fixture.ctx.db.update(charts).set({ currentVersionId: null }).where(inArray(charts.id, ids));
      await fixture.ctx.db.delete(chartVersions).where(inArray(chartVersions.chartId, ids));
      await fixture.ctx.db.delete(charts).where(inArray(charts.id, ids));
    }
    await cleanupStorageFixture(fixture.ctx.db, owners, [fixture.policy.id], undefined, true);
  }
  if (directory) await rm(directory, { recursive: true, force: true });
}, 30000);

test("chart owners can acknowledge anchored feedback and link a fix only to a newer public version", async () => {
  const { ctx } = fixture;
  const owner = await account(), reporter = await account(), other = await account();
  const draft = await createChart(ctx, owner, (await chartFile(owner)).id);
  const chart = await publishChart(ctx, owner, draft.id, { expectedRevision: draft.revision, versionId: draft.currentVersionId!, confirmOriginalArchive: true });
  const sourceVersionId = chart.publication!.versionId;
  const request = { idempotencyKey: crypto.randomUUID(), body: "Check the note at 00:00.200", difficulty: 4, timestampMs: 200, versionId: sourceVersionId, feedbackKind: "issue" as const };
  const message = await createChartMessage(ctx, reporter, chart.publicId!, request);
  expect(message.feedback).toEqual({ kind: "issue", status: "open", revision: 1, fixVersionId: null, fixVersionNumber: null });
  expect((await createChartMessage(ctx, reporter, chart.publicId!, request)).id).toBe(message.id);
  await expect(createChartMessage(ctx, other, chart.publicId!, { ...request, rootId: message.id })).rejects.toMatchObject({ status: 400 });
  const legacy = await createChartMessage(ctx, other, chart.publicId!, { ...request, idempotencyKey: crypto.randomUUID(), feedbackKind: undefined });
  expect(legacy.feedback).toBeUndefined();
  expect((await listChartDiscussion(ctx, chart.publicId!)).items.find(item => item.id === message.id)?.feedback).toEqual(message.feedback!);
  expect((await listChartFeedback(ctx, owner, { chart: chart.publicId!, status: "open" })).items[0]).toMatchObject({
    id: message.id, sourceVersionId, sourceVersionNumber: 1, currentVersionId: sourceVersionId,
    message: { difficulty: 4, timestampMs: 200, locatable: true },
  });
  expect((await listChartFeedback(ctx, reporter, {})).items).toEqual([]);
  await expect(updateChartFeedback(ctx, other, message.id, { expectedRevision: 1, status: "acknowledged" })).rejects.toMatchObject({ status: 404 });

  const newest = await appendChartVersion(ctx, owner, chart.id, { expectedRevision: chart.revision, fileId: (await chartFile(owner)).id });
  const fixVersionId = newest.currentVersionId!;
  await expect(updateChartFeedback(ctx, owner, message.id, { expectedRevision: 1, status: "fixed", fixVersionId })).rejects.toMatchObject({ status: 409 });
  const ack = { expectedRevision: 1, status: "acknowledged" as const };
  expect((await updateChartFeedback(ctx, owner, message.id, ack)).feedback.revision).toBe(2);
  expect((await updateChartFeedback(ctx, owner, message.id, ack)).feedback.revision).toBe(2);
  await dispatchDiscussionOutbox(ctx);
  const original = await listNotifications(ctx, reporter, { kind: "chart_feedback" });
  expect(original.items).toHaveLength(1);
  expect(original.items[0]).toMatchObject({ href: `/charts/${chart.publicId}#message-${message.id}`, feedback: { status: "acknowledged", versionNumber: null } });

  await publishChart(ctx, owner, chart.id, { expectedRevision: newest.revision, versionId: fixVersionId, confirmOriginalArchive: true });
  const fix = { expectedRevision: 2, status: "fixed" as const, fixVersionId };
  const fixed = await updateChartFeedback(ctx, owner, message.id, fix);
  expect(fixed).toMatchObject({ sourceVersionId, currentVersionId: fixVersionId, currentVersionNumber: 2,
    message: { difficulty: 4, timestampMs: 200, locatable: false }, feedback: { status: "fixed", fixVersionId, fixVersionNumber: 2, revision: 3 } });
  expect((await updateChartFeedback(ctx, owner, message.id, fix)).feedback.revision).toBe(3);
  await dispatchDiscussionOutbox(ctx);
  await dispatchDiscussionOutbox(ctx);
  const notices = await listNotifications(ctx, reporter, { kind: "chart_feedback", unread: true });
  expect(notices.items).toHaveLength(2);
  expect(notices.items[0]).toMatchObject({ href: `/charts/${chart.publicId}`, feedback: { status: "fixed", versionNumber: 2 } });
  expect((await listNotifications(ctx, other, { kind: "chart_feedback" })).items).toEqual([]);
  await readNotifications(ctx, reporter, [notices.items[0]!.id]);
  expect((await listNotifications(ctx, reporter, { kind: "chart_feedback", unread: true })).items).toHaveLength(1);

  await removeMessage(ctx, reporter, message.id, message.revision);
  expect((await listChartFeedback(ctx, owner, {})).items).toEqual([]);
  expect(await listNotifications(ctx, reporter, { kind: "chart_feedback" })).toMatchObject({ items: [], unreadCount: 0 });
});
