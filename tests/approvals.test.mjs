import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const root = path.resolve(new URL("..", import.meta.url).pathname);
const cli = path.join(root, "bin/codex-cli");
const fake = path.join(root, "tests/fixtures/fake-codex.mjs");
const labels = ["command", "file", "permissions", "legacy-exec", "legacy-patch", "elicitation", "elicitation-raw", "elicitation-boolean", "elicitation-enum", "elicitation-null-turn", "elicitation-url", "elicitation-data", "elicitation-device"];

function invoke(workspace, args) {
  return spawnSync(process.execPath, [cli, "--cwd", workspace, "--broker-socket", path.join(workspace, "broker.sock"), "--codex", fake, ...args], {
    encoding: "utf8", timeout: 10000, env: { ...process.env, FAKE_CODEX_TRACE: path.join(workspace, "trace.jsonl"), CODEX_CLI_TEST_BROKER_LEASE_SECONDS: "60" },
  });
}

async function lastResponse(workspace) {
  return (await readFile(path.join(workspace, "trace.jsonl"), "utf8")).trim().split("\n").map(JSON.parse).findLast((entry) => entry.id?.startsWith?.("matrix-") && entry.result)?.result;
}

for (const transport of ["--direct", "--broker"]) {
  test(`${transport} maps every approval family and policy to its wire response`, async (t) => {
    const workspace = await mkdtemp(path.join(os.tmpdir(), "cdx approvals "));
    if (transport === "--broker") {
      t.after(() => invoke(workspace, ["--broker", "stop"]));
      const started = invoke(workspace, ["--broker", "start"]);
      assert.equal(started.status, 0, started.stderr);
    }
    for (const policy of ["decline", "accept", "accept-for-session"]) {
      for (const label of labels) {
        const result = invoke(workspace, [transport, "--new", "--approval", policy, "--approval-log", "approvals.toml", `approval case:${label}`]);
        assert.equal(result.status, 0, `${transport} ${policy} ${label}: ${result.stderr}`);
        const response = await lastResponse(workspace);
        const accepted = policy !== "decline";
        if (label.startsWith("elicitation")) {
          const action = accepted && !["elicitation-data", "elicitation-device"].includes(label) ? "accept" : "decline";
          const expected = { action };
          if (action === "accept" && label !== "elicitation-url") expected.content = label === "elicitation-boolean" ? { approved: true } : label === "elicitation-enum" ? { decision: "accept" } : {};
          assert.deepEqual(response, expected, `${policy} ${label}`);
          if (accepted && action === "decline") assert.match(result.stderr, /requires form input/);
        } else if (label === "permissions") {
          assert.deepEqual(response, { permissions: accepted ? { network: { enabled: true }, fileSystem: { write: ["/tmp/approval-test"] } } : {}, scope: policy === "accept-for-session" ? "session" : "turn" });
        } else if (label.startsWith("legacy")) {
          assert.deepEqual(response, { decision: accepted ? (policy === "accept-for-session" ? "approved_for_session" : "approved") : { denied: { rejection: "Declined by codex-cli approval policy" } } });
        } else assert.deepEqual(response, { decision: policy === "accept-for-session" ? "acceptForSession" : policy });
      }
    }
    const log = await readFile(path.join(workspace, "approvals.toml"), "utf8");
    assert.match(log, /method = "mcpServer\/elicitation\/request"/);
    assert.match(log, /method = "item\/permissions\/requestApproval"/);
    if (transport === "--broker") {
      for (const label of ["elicitation-wrong-thread", "elicitation-wrong-turn"]) {
        const result = invoke(workspace, [transport, "--new", "--approval", "accept", `approval case:${label}`]);
        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(await lastResponse(workspace), { action: "decline" });
      }
      const result = invoke(workspace, [transport, "--new", "--approval", "accept", "--json", "approval case:permissions"]);
      assert.equal(result.status, 0, result.stderr);
      const events = result.stdout.trim().split("\n").map(JSON.parse);
      assert.ok(events.some((event) => event.method === "item/permissions/requestApproval"));
    }
  });
}

function interactive(workspace, label, answer) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(path.join(workspace, "broker.sock"));
    let buffer = "";
    let timer = setTimeout(() => { socket.destroy(); reject(new Error("interactive approval timed out")); }, 10000);
    socket.setEncoding("utf8");
    socket.on("error", reject);
    socket.on("connect", () => socket.write(`${JSON.stringify({ version: 1, type: "run", new: true, cwd: workspace, prompt: `approval case:${label}`, approval: "decline", approvalMcp: "accept", approvalPermissions: "decline", interactive: true, json: false, timeout: 5 })}\n`));
    socket.on("data", (chunk) => {
      buffer += chunk;
      for (;;) {
        const newline = buffer.indexOf("\n");
        if (newline === -1) break;
        const message = JSON.parse(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        if (message.type === "approval") {
          assert.ok(message.request.method);
          socket.write(`${JSON.stringify({ version: 1, type: "approval-response", requestId: message.requestId, ...answer })}\n`);
        }
        if (message.type === "completed" || message.type === "error") {
          clearTimeout(timer); socket.end();
          if (message.type === "error") reject(new Error(message.message)); else resolve();
        }
      }
    });
  });
}

test("broker interactive approvals preserve protocol types and form content", async (t) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "cdx interactive approvals "));
  t.after(() => invoke(workspace, ["--broker", "stop"]));
  const started = invoke(workspace, ["--broker", "start"]);
  assert.equal(started.status, 0, started.stderr);
  await interactive(workspace, "elicitation-data", { decision: "accept", content: { name: "Ada" } });
  assert.deepEqual(await lastResponse(workspace), { action: "accept", content: { name: "Ada" } });
  await interactive(workspace, "elicitation", { decision: "decline" });
  assert.deepEqual(await lastResponse(workspace), { action: "decline" });
  await interactive(workspace, "permissions", { decision: "acceptForSession" });
  assert.equal((await lastResponse(workspace)).scope, "session");
});
