import type { RoomLiveEvent } from "@/shared/room";

type RoomSession = { sessionId: string; accountId: string };
type SessionState = { accountId: string; active: boolean };
type RoomTransport = { send(frame: string): void; close(code: number): void; ping(): boolean };
type RoomClient = RoomSession & { transport: RoomTransport };

const frame = (type: RoomLiveEvent["type"]) => JSON.stringify({ type });

export function createRoomRealtime(
  verify: (sessions: string[]) => Promise<ReadonlyMap<string, SessionState>>,
  perAccount = 4,
  totalLimit = 384,
) {
  const clients = new Set<RoomClient>();
  const accountCounts = new Map<string, number>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let flushing = false, stopped = false, dirty = false, heartbeat = false;

  function remove(client: RoomClient) {
    if (!clients.delete(client)) return;
    const count = accountCounts.get(client.accountId)! - 1;
    if (count) accountCounts.set(client.accountId, count);
    else accountCounts.delete(client.accountId);
  }

  function close(client: RoomClient, code: number) {
    remove(client);
    client.transport.close(code);
  }

  function schedule() {
    if (timer || stopped || flushing || !clients.size || (!dirty && !heartbeat)) return;
    timer = setTimeout(() => { timer = undefined; void flush(); }, 100);
    timer.unref();
  }

  async function flush() {
    const sendChange = dirty, sendHeartbeat = heartbeat;
    dirty = false;
    heartbeat = false;
    const batch = [...clients];
    if (!batch.length) return;
    flushing = true;
    try {
      const verified = await verify([...new Set(batch.map(client => client.sessionId))]);
      for (const client of batch) {
        if (!clients.has(client)) continue;
        const session = verified.get(client.sessionId);
        if (!session || session.accountId !== client.accountId) { close(client, 4401); continue; }
        if (!session.active) { close(client, 4403); continue; }
        try {
          if (sendHeartbeat && !client.transport.ping()) { close(client, 1001); continue; }
          if (sendChange) client.transport.send(frame("room.changed"));
          if (sendHeartbeat) client.transport.send(frame("room.heartbeat"));
        } catch {
          if (clients.has(client)) close(client, 1011);
        }
      }
    } catch {
      for (const client of batch) if (clients.has(client)) close(client, 1011);
    } finally {
      flushing = false;
      schedule();
    }
  }

  return {
    connect(session: RoomSession, transport: RoomTransport) {
      const count = accountCounts.get(session.accountId) ?? 0;
      if (stopped || clients.size >= totalLimit || count >= perAccount) {
        transport.close(stopped ? 1001 : 1013);
        return () => {};
      }
      const client = { ...session, transport };
      clients.add(client);
      accountCounts.set(session.accountId, count + 1);
      schedule();
      return () => remove(client);
    },
    changed() { if (clients.size) { dirty = true; schedule(); } },
    heartbeat() { if (clients.size) { heartbeat = true; schedule(); } },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      const count = clients.size;
      for (const client of clients) close(client, 1001);
      return count;
    },
  };
}
