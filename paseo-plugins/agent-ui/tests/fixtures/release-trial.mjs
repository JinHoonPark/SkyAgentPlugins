import { createPaseoClient } from "@getpaseo/client";
import { randomUUID } from "node:crypto";
import { open, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";

const [id, suppliedGate] = process.argv.slice(2);
const gate = resolve(suppliedGate);
const trial = await realpath(".skywork/paseo-orchestration/2026-11-25-agent-ui/m1-trial");
const parent = await realpath(dirname(gate));
const withinTrial = relative(trial, parent);
if (!withinTrial || withinTrial.startsWith("..") || isAbsolute(withinTrial) ||
    !["repair-success-end", "repair-failure-end", "race-end"].includes(basename(gate))) {
  throw new Error("fixture gate must belong to the trial workspace");
}
const clientId = "m1-fixture-" + randomUUID();
const client = createPaseoClient({
  url: "ws://127.0.0.1:6869/ws", clientId, appVersion: "0.17.4",
  connectTimeoutMs: 3000, reconnect: { enabled: false },
});
await client.connect();
const agent = client.agents.ref(id);
let sent = false;
let dispatch;
const sub = agent.timeline.subscribe(({ event }) => {
  if (event.type === "turn_completed" || (event.type === "timeline" && event.item.type === "user_message")) {
    console.log(JSON.stringify({ clientId, event: event.type, turnId: event.turnId,
      repair: event.item?.text?.startsWith("[A2UI-REPAIR] "), time: Date.now() }));
  }
  if (event.type === "turn_completed" && basename(gate) === "race-end" && !sent) {
    sent = true;
    dispatch = agent.send("newer user message");
  }
});
try {
  await sub.ready;
  console.log(JSON.stringify({ clientId, ready: true, gate, time: Date.now() }));
  await (await open(gate, "wx")).close();
  await new Promise(resolve => setTimeout(resolve, 4500));
  await dispatch;
} finally {
  sub();
  await client.close();
}
