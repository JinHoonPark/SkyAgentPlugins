import { createPaseoClient } from "@getpaseo/client";
import { randomUUID } from "node:crypto";

const client = createPaseoClient({
  url: "ws://127.0.0.1:6869/ws", clientId: "m1-trial-" + randomUUID(), appVersion: "0.17.4",
  connectTimeoutMs: 3000, reconnect: { enabled: false },
});
try {
  await client.connect();
  const snapshot = await client.agents.ref(process.argv[2]).timeline.refetch({ direction: "tail", limit: 60 });
  if (snapshot.error) throw new Error(snapshot.error);
  console.log(JSON.stringify(snapshot.entries.map(({ seqStart, seqEnd, turnId, item }) => ({
    seqStart, seqEnd, turnId, type: item.type, messageId: item.messageId,
    text: item.text?.slice(0, 1000), bytes: item.text ? Buffer.byteLength(item.text) : undefined,
  })), null, 2));
} finally {
  await client.close();
}
