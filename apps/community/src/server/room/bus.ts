import { RedisClient } from "bun";

/** Pub/Sub carries a body-free invalidation. Local updates and HTTP history remain available during a Redis outage. */
export function createRoomBus(input: { url: string; publisher: RedisClient; origin: string; changed(): void; onError(error: unknown): void }) {
  const channel = `adxc:room:${new URL(input.origin).host}:changed`;
  const self = crypto.randomUUID();
  let subscriber: RedisClient | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  function subscribe() {
    if (stopped || subscriber) return;
    const client = new RedisClient(input.url, { autoReconnect: false, enableOfflineQueue: false, connectionTimeout: 2000 });
    subscriber = client;
    function disconnected(error?: unknown) {
      if (subscriber !== client) return;
      subscriber = undefined;
      client.close();
      if (error) input.onError(error);
      if (!stopped) {
        retry = setTimeout(subscribe, 2000);
        retry.unref();
      }
    }
    client.onclose = disconnected;
    void (async () => {
      await client.connect();
      await client.subscribe(channel, message => { if (message !== self) input.changed(); });
      if (subscriber === client) input.changed();
    })().catch(disconnected);
  }

  subscribe();
  return {
    changed() {
      if (stopped) return;
      input.changed();
      void input.publisher.publish(channel, self).catch(input.onError);
    },
    stop() {
      stopped = true;
      if (retry) clearTimeout(retry);
      const client = subscriber;
      subscriber = undefined;
      client?.close();
    },
  };
}
