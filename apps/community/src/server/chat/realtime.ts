type Transport = {
  send(frame: string): void;
  close(code: number): void;
  verify(): Promise<boolean>;
};

type Client = {
  deliver(frame: string): Promise<void>;
  close(code: number): void;
};

const changedFrame = JSON.stringify({ type: "changed" });
const heartbeatFrame = JSON.stringify({ type: "heartbeat" });

export function createChatRealtime(perAccount = 8, totalLimit = 512) {
  const groups = new Map<string, Set<Client>>();
  let total = 0;
  let stopped = false;

  function connect(accountId: string, transport: Transport): () => void {
    const group = groups.get(accountId) ?? new Set<Client>();
    if (stopped || group.size >= perAccount || total >= totalLimit) {
      transport.close(stopped ? 1001 : 1013);
      return () => {};
    }

    let verification: Promise<boolean> | undefined;
    const remove = () => {
      if (!group.delete(client)) return;
      total--;
      if (!group.size) groups.delete(accountId);
    };
    const client: Client = {
      close(code) {
        remove();
        transport.close(code);
      },
      async deliver(frame) {
        try {
          verification ??= transport.verify().finally(() => { verification = undefined; });
          const allowed = await verification;
          if (!group.has(client)) return;
          if (!allowed) return client.close(4401);
          transport.send(frame);
        } catch {
          if (group.has(client)) client.close(1011);
        }
      },
    };
    group.add(client);
    groups.set(accountId, group);
    total++;
    return remove;
  }

  return {
    connect,
    async changed(...accountIds: string[]) {
      const clients = [...new Set(accountIds)].flatMap(id => [...(groups.get(id) ?? [])]);
      await Promise.allSettled(clients.map(client => client.deliver(changedFrame)));
    },
    async heartbeat() {
      const clients = [...groups.values()].flatMap(group => [...group]);
      await Promise.allSettled(clients.map(client => client.deliver(heartbeatFrame)));
    },
    stop() {
      stopped = true;
      const clients = [...groups.values()].flatMap(group => [...group]);
      for (const client of clients) client.close(1001);
      return clients.length;
    },
  };
}

export const chatRealtime = createChatRealtime();

/** Called after a committed HTTP mutation. No private payload crosses this channel. */
export function chatChanged(...accountIds: string[]): void {
  void chatRealtime.changed(...accountIds);
}
