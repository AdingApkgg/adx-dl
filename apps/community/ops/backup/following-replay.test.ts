import { beforeAll,expect,test } from "bun:test";
import { Client } from "pg";
import { eq,sql } from "drizzle-orm";
import { resetTestDatabase,testDbHandle } from "../../src/server/testing/test-db";
import { testDatabaseUrl } from "../../src/server/testing/services";
import { user,communityFollowingStatus } from "../../src/server/db/schema";
import { replayFollowingFact,finishFollowingReplay } from "./following-replay";
import type { JournalRecord } from "./journal";
beforeAll(resetTestDatabase);
const at=(n:number)=>new Date(Date.UTC(2026,9,19,0,0,n)).toISOString();
test("an older unread group cannot displace a newer group in the restored snapshot",async()=>{
 const {db}=testDbHandle(),viewer=crypto.randomUUID(),author=crypto.randomUUID();await db.insert(user).values([viewer,author].map(id=>({id,name:"Replay",email:`${id}@placeholder.invalid`})));
 const newer=crypto.randomUUID(),older=crypto.randomUUID();
 await db.execute(sql`insert into community_update_notifications(id,user_id,author_id,event_id,event_at,created_at,read_at,revision,journal_sequence) values(${newer}::uuid,${viewer},${author},${crypto.randomUUID()}::uuid,${at(20)}::timestamptz,${at(20)}::timestamptz,null,1,20)`);
 const fact={version:1,entity:"notification",id:older,revision:1,userId:viewer,authorId:author,eventId:crypto.randomUUID(),eventAt:at(10),createdAt:at(10),readAt:null};
 const record={sequence:10,kind:"private_social",payload:fact,userId:null,fileId:null,sha256:null,generation:null,createdAt:at(10)} as JournalRecord;
 const c=new Client({connectionString:testDatabaseUrl()});await c.connect();try{await replayFollowingFact(c,record);}finally{await c.end();}
 const result=await db.execute(sql`select id from community_update_notifications where user_id=${viewer} and read_at is null`);expect(result.rows.map(r=>r.id)).toEqual([newer]);
 await db.delete(user).where(eq(user.id,viewer));await db.delete(user).where(eq(user.id,author));
});
test("an unexported private projection closes only following after recovery",async()=>{
 const {db}=testDbHandle(),id=crypto.randomUUID();
 await db.execute(sql`insert into community_following_accounts(user_id,revision,cutoff_at,journal_sequence) values(${id},1,clock_timestamp(),999999999)`);
 const c=new Client({connectionString:testDatabaseUrl()});await c.connect();try{await finishFollowingReplay(c,0);}finally{await c.end();}
 expect((await db.select().from(communityFollowingStatus))[0]?.ready).toBe(false);
 await db.execute(sql`delete from community_following_accounts where user_id=${id}`);await db.update(communityFollowingStatus).set({ready:true});
});

test("social replay keeps a removed follower and muted preferences from resurfacing", async () => {
 const {db}=testDbHandle(),recipient=crypto.randomUUID(),follower=crypto.randomUUID(),followId=crypto.randomUUID();
 const c=new Client({connectionString:testDatabaseUrl()});
 await c.connect();
 try {
  await db.insert(user).values([recipient,follower].map(id=>({id,name:"Replay social",email:`${id}@placeholder.invalid`})));
  const follow={version:1,entity:"follow",id:followId,userId:follower,authorId:recipient,revision:1,followedAt:at(10),notifySince:null,updatedAt:at(10)} as const;
  const base={kind:"private_social",userId:null,fileId:null,sha256:null,generation:null} as const;
  const older={...base,sequence:100,createdAt:at(10),payload:follow};
  await replayFollowingFact(c,older);
  await c.query("insert into discussion_notifications(id,user_id,kind,event_id,event_at) values($1,$2,'new_follower',$1,$3)",[followId,recipient,at(10)]);
  await replayFollowingFact(c,{...base,sequence:101,createdAt:at(11),payload:{...follow,revision:2,followedAt:null,updatedAt:at(11)}});
  await replayFollowingFact(c,older);
  const preferences={version:1,entity:"preferences",id:recipient,userId:recipient,revision:1,newFollower:true,reply:true,authorUpdate:true} as const;
  await replayFollowingFact(c,{...base,sequence:102,createdAt:at(12),payload:preferences});
  await replayFollowingFact(c,{...base,sequence:103,createdAt:at(13),payload:{...preferences,revision:2,newFollower:false,reply:false,authorUpdate:false}});
  await replayFollowingFact(c,{...base,sequence:102,createdAt:at(12),payload:preferences});
  expect((await c.query("select followed_at,revision from community_follows where id=$1",[followId])).rows).toEqual([{followed_at:null,revision:2}]);
  expect((await c.query("select 1 from discussion_notifications where id=$1",[followId])).rowCount).toBe(0);
  expect((await c.query("select new_follower,reply,author_update from social_notification_preferences where user_id=$1",[recipient])).rows)
   .toEqual([{new_follower:false,reply:false,author_update:false}]);
 } finally {
  await c.query("delete from community_follows where id=$1",[followId]);
  await c.query("delete from community_private_states where key in ($1,$2)",[`follow:${followId}`,`preferences:${recipient}`]);
  await c.query('delete from "user" where id=any($1::text[])',[[recipient,follower]]);
  await c.end();
 }
});
