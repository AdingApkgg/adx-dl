import {createHash} from "node:crypto";
import {and,desc,eq,isNull,sql} from "drizzle-orm";
import {HTTPException} from "hono/http-exception";
import type {WorkbenchFilters,WorkbenchPage,WorkbenchItem,VersionFingerprint,SourceBinding} from "@/shared/author-workbench";
import {charts,chartVersions,chartPublications,chartPublicIds,chartModerations,storageJournalProgress,files,blobs,user} from "../db/schema";
import type {StorageContext} from "../storage/contracts";
import {StorageError} from "../storage/errors";
import {UUID_PATTERN} from "../uuid";
import {getChart,publicationDto} from "./service";
import {chartUsage} from "./upload-rules";
import {verifiedCasManifest} from "./cas-manifest";
import {resolveChartAsset} from "./assets";
const missing=()=>new StorageError(404,"NOT_FOUND");
const invalid=()=>new HTTPException(400,{message:"Invalid workbench request"});
export async function listWorkbench(ctx:StorageContext,ownerId:string,input:WorkbenchFilters={}):Promise<WorkbenchPage>{
 const q=(input.q??"").trim(),status=input.status??"all";
 if((input.q?.length??0)>240||[...q].length>120||/[\p{Cc}]/u.test(q)||!["all","draft","published","hidden"].includes(status))throw invalid();
 const filterKey=createHash("sha256").update(JSON.stringify({ownerId,q,status,changed:!!input.changed,warnings:!!input.warnings,pending:!!input.pending})).digest("hex");
 let cursor:{id:string;at:string;key:string}|undefined;
 if(input.cursor){try{if(input.cursor.length>512)throw invalid();cursor=JSON.parse(Buffer.from(input.cursor,"base64url").toString());if(!cursor||cursor.key!==filterKey||!UUID_PATTERN.test(cursor.id)||new Date(cursor.at).toISOString()!==cursor.at)throw invalid();}catch{throw invalid();}}
 return ctx.db.transaction(async tx=>{
  const [active]=await tx.select({id:user.id}).from(user).where(and(eq(user.id,ownerId),eq(user.status,"active")));
  if(!active)throw new StorageError(403,"ACCOUNT_INACTIVE");
  const [progress]=await tx.select().from(storageJournalProgress).where(eq(storageJournalProgress.id,"global"));
  const currentVersion = and(eq(chartVersions.id, charts.currentVersionId), eq(chartVersions.chartId, charts.id), isNull(chartVersions.deletedAt));
  const owned = and(eq(charts.ownerId, ownerId), isNull(charts.deletedAt));
  const published = sql`${chartPublications.chartId} is not null`;
  const hidden = sql`${chartModerations.chartId} is not null`;
  const pending = sql`${charts.publicationSequence} > ${progress?.exportedSequence ?? 0}`;
  const hasWarnings = sql`jsonb_array_length(${chartVersions.summary}->'warnings') > 0`;
  const changed = sql<boolean>`(${published} and (
    ${chartPublications.versionId} <> ${charts.currentVersionId}
    or ${chartPublications.title} <> ${charts.title}
    or ${chartPublications.artist} <> ${charts.artist}
    or ${chartPublications.description} <> ${charts.description}
    or ${chartPublications.credits} <> ${charts.credits}
    or ${chartPublications.tags} <> ${charts.tags}
    or ${chartPublications.aliases} <> ${charts.aliases}
    or ${chartPublications.releaseNote} <> ${chartVersions.releaseNote}
  ))`;
  const versionCount = sql<number>`(select count(*)::int from chart_versions v where v.chart_id = ${charts.id} and v.deleted_at is null)`;
  const [counts] = await tx.select({
    total: sql<number>`count(*)::int`, private: sql<number>`(count(*) filter (where not (${published})))::int`,
    published: sql<number>`(count(*) filter (where ${published}))::int`,
    changed: sql<number>`(count(*) filter (where ${changed}))::int`,
    warnings: sql<number>`(count(*) filter (where ${hasWarnings}))::int`,
    pending: sql<number>`(count(*) filter (where ${pending}))::int`,
    hidden: sql<number>`(count(*) filter (where ${hidden}))::int`,
  }).from(charts).innerJoin(chartVersions, currentVersion)
    .leftJoin(chartPublications, eq(chartPublications.chartId, charts.id))
    .leftJoin(chartModerations, eq(chartModerations.chartId, charts.id)).where(owned);
  const updatedAt = sql`date_trunc('milliseconds', ${charts.updatedAt})`;
  const statusFilter = status === "draft" ? sql`not (${published})` : status === "published" ? published : status === "hidden" ? hidden : undefined;
  const rows = await tx.select({
    chart: charts, summary: chartVersions.summary, currentOrdinal: chartVersions.ordinal,
    publication: chartPublications, publicId: chartPublicIds.publicId, moderated: sql<boolean>`${hidden}`,
    changed, publicationPending: sql<boolean>`${pending}`, versionCount,
    publishedOrdinal: sql<number | null>`(select v.ordinal from chart_versions v where v.id = ${chartPublications.versionId} and v.chart_id = ${charts.id} and v.deleted_at is null)`,
  }).from(charts).innerJoin(chartVersions, currentVersion)
    .leftJoin(chartPublications, eq(chartPublications.chartId, charts.id))
    .leftJoin(chartPublicIds, eq(chartPublicIds.chartId, charts.id))
    .leftJoin(chartModerations, eq(chartModerations.chartId, charts.id))
    .where(and(owned, statusFilter, input.changed ? changed : undefined, input.warnings ? hasWarnings : undefined,
      input.pending ? pending : undefined,
      q ? sql`(strpos(lower(${charts.title}), lower(${q})) > 0 or strpos(lower(${charts.artist}), lower(${q})) > 0)` : undefined,
      cursor ? sql`(${updatedAt}, ${charts.id}) < (${cursor.at}::timestamptz, ${cursor.id}::uuid)` : undefined))
    .orderBy(desc(updatedAt), desc(charts.id)).limit(21);
  const items: WorkbenchItem[] = rows.slice(0, 20).map(row => {
    const { chart, publication, publicId, summary, currentOrdinal, versionCount, changed, publishedOrdinal, moderated, publicationPending } = row;
    return {
      id: chart.id, title: chart.title, artist: chart.artist, description: chart.description, credits: chart.credits,
      tags: chart.tags, aliases: chart.aliases, revision: chart.revision, currentVersionId: chart.currentVersionId!,
      updatedAt: chart.updatedAt.toISOString(), publicId: publicId?.toString() ?? null,
      publication: publication ? publicationDto(publication) : null, publicationPending,
      summary, currentOrdinal, versionCount, publishedOrdinal, warningCount: summary.warnings.length, changed, moderated,
    };
  });
  const targets = await tx.select({ id: charts.id, title: charts.title, revision: charts.revision, versionCount })
    .from(charts).innerJoin(chartVersions, currentVersion).where(owned).orderBy(desc(updatedAt), desc(charts.id));
  const last = items.at(-1);
  return { items, counts, targets, usage: await chartUsage(tx, ownerId, Boolean(ctx.publicCas)),
    nextCursor: rows.length > 20 && last
      ? Buffer.from(JSON.stringify({ id: last.id, at: last.updatedAt, key: filterKey })).toString("base64url") : null };

 },{isolationLevel:"repeatable read",accessMode:"read only"});
}
export async function versionFingerprint(ctx:StorageContext,ownerId:string,chartId:string,versionId:string):Promise<VersionFingerprint>{
 if(!UUID_PATTERN.test(versionId))throw missing();
 const chart=await getChart(ctx,ownerId,chartId),version=chart.versions.find(v=>v.id===versionId);
 if(!version)throw missing();
 const [cas]=await ctx.db.select({manifest:chartVersions.casManifest}).from(chartVersions)
  .where(and(eq(chartVersions.id,version.id),eq(chartVersions.chartId,chart.id),isNull(chartVersions.deletedAt)));
 if(cas?.manifest){
  const manifest=verifiedCasManifest(cas.manifest),assets:VersionFingerprint["assets"]={};
  for(const {role,sha256,size,mime} of manifest.preview)assets[role]={sha256,size,mime};
  return {versionId,source:{sha256:manifest.archiveSha256,size:manifest.sourceSize},assets};
 }
 if(!version.sourceFileId)throw missing();
 const [source]=await ctx.db.select({sha256:blobs.sha256,size:files.size}).from(files).innerJoin(blobs,eq(blobs.id,files.blobId))
  .where(and(eq(files.id,version.sourceFileId),eq(files.ownerId,ownerId),eq(files.state,"ready"),isNull(files.deletedAt),eq(blobs.state,"ready")));
 if(!source)throw missing();
 const assets:VersionFingerprint["assets"]={};
 const roles=["maidata",...(version.summary.audio?["audio"]:[]),...(version.summary.hasCover?["cover"]:[])] as const;
 for(const role of roles){const asset=await resolveChartAsset(ctx,ownerId,chartId,versionId,role);assets[role as keyof typeof assets]={sha256:asset.sha256,size:asset.size,mime:asset.mime};}
 return {versionId,source,assets};
}
export async function sourceBinding(ctx:StorageContext,ownerId:string,fileId:string):Promise<SourceBinding>{
 if(!UUID_PATTERN.test(fileId))throw missing();
 const [file]=await ctx.db.select({file:files}).from(files).innerJoin(user,and(eq(user.id,files.ownerId),eq(user.status,"active"))).where(and(eq(files.id,fileId),eq(files.ownerId,ownerId),eq(files.purpose,"chart-source")));
 if(!file)throw missing();
 const [bound]=await ctx.db.select({chart:charts,version:chartVersions}).from(chartVersions).innerJoin(charts,eq(charts.id,chartVersions.chartId)).where(eq(chartVersions.sourceFileId,fileId));
 if(bound){if(bound.chart.ownerId!==ownerId||bound.chart.deletedAt||bound.version.deletedAt)return {state:"unavailable"};return {state:"bound",chartId:bound.chart.id,versionId:bound.version.id};}
 return file.file.deletedAt||file.file.state!=="ready"?{state:"unavailable"}:{state:"unbound"};
}
