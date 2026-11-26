import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import test from "node:test";
import { approvalCategory, approvalPolicy, parseArgs } from "../bin/codex-cli";

const root = path.resolve(new URL("..", import.meta.url).pathname);
const cli = path.join(root, "bin/codex-cli");
const fake = path.join(root, "tests/fixtures/fake-codex.mjs");
const families = [
  ["command", "approvalCommand", "command", "item/commandExecution/requestApproval"],
  ["file", "approvalFile", "file", "item/fileChange/requestApproval"],
  ["permissions", "approvalPermissions", "permissions", "item/permissions/requestApproval"],
  ["mcp", "approvalMcp", "elicitation", "mcpServer/elicitation/request"],
  ["command", "approvalCommand", "legacy-exec", "execCommandApproval"],
  ["file", "approvalFile", "legacy-patch", "applyPatchApproval"],
];

function invoke(workspace, args, environment = {}) {
  const cleanEnvironment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^CDXCLI_|^CDX_CONFIG$/i.test(key)));
  return spawnSync(process.execPath, [cli, "--cwd", workspace, "--broker-socket", path.join(workspace, "broker.sock"), "--codex", fake, ...args], {
    cwd: workspace, encoding: "utf8", timeout: 10000,
    env: { ...cleanEnvironment, HOME: path.join(workspace, "home"), CODEX_HOME: path.join(workspace, "home/.codex"), ...environment, FAKE_CODEX_TRACE: path.join(workspace, "trace.jsonl"), CODEX_CLI_TEST_BROKER_LEASE_SECONDS: "60" },
  });
}

test("approval categories resolve specific policies, fallback, and explicit inheritance", () => {
  for (const [category, key, , method] of families) {
    const request = { method };
    assert.equal(approvalCategory(request), category);
    assert.equal(approvalPolicy(parseArgs(["--approval", "accept"]), request), "accept");
    assert.equal(approvalPolicy(parseArgs([`--approval-${category}`, "decline", "--approval", "accept"]), request), "decline");
    assert.equal(approvalPolicy(parseArgs([`--approval-${category}`, "accept", `--approval-${category}`, "inherit"]), request), "decline");
    assert.equal(parseArgs([])[key], "inherit");
    assert.throws(() => parseArgs([`--approval-${category}`, "always"]), /must be inherit, decline, accept, or accept-for-session/);
  }
  assert.equal(approvalCategory({ method: "elicitation/create" }), "mcp");
  assert.equal(approvalCategory({ method: "item/future/requestApproval" }), "other");
  assert.equal(approvalPolicy({ approval: "decline", approvalMcp: "accept" }, { method: "item/future/requestApproval" }), "decline");
});

for (const transport of ["--direct", "--broker"]) {
  test(`${transport} category policies override global policy with correct response and audit records`, async (t) => {
    const workspace = await mkdtemp(path.join(os.tmpdir(), "cdx category policies "));
    if (transport === "--broker") {
      t.after(() => invoke(workspace, ["--broker", "stop"]));
      const started = invoke(workspace, ["--broker", "start"]);
      assert.equal(started.status, 0, started.stderr);
    }
    for (const [category, , label] of families) {
      for (const policy of ["decline", "accept-for-session"]) {
        const global = policy === "decline" ? "accept" : "decline";
        const result = invoke(workspace, [transport, "--new", "--approval", global, `--approval-${category}`, policy, "--approval-log", "approvals.toml", `approval case:${label}`]);
        assert.equal(result.status, 0, `${category} ${policy}: ${result.stderr}`);
        const messages = (await readFile(path.join(workspace, "trace.jsonl"), "utf8")).trim().split("\n").map(JSON.parse);
        const reply = messages.findLast((entry) => entry.id?.startsWith?.("matrix-") && entry.result)?.result;
        if (category === "mcp") assert.equal(reply.action, policy === "decline" ? "decline" : "accept");
        else if (category === "permissions") {
          assert.equal(reply.scope, policy === "decline" ? "turn" : "session");
          assert.equal(Boolean(reply.permissions.network?.enabled), policy !== "decline");
        } else if (label.startsWith("legacy")) {
          if (policy === "decline") assert.ok(reply.decision.denied);
          else assert.equal(reply.decision, "approved_for_session");
        } else assert.equal(reply.decision, policy === "decline" ? "decline" : "acceptForSession");
      }
    }
    const log = await readFile(path.join(workspace, "approvals.toml"), "utf8");
    for (const category of ["command", "file", "permissions", "mcp"]) assert.ok(log.includes(`category = "${category}"`));
    assert.match(log, /policy = "accept-for-session"/);
    assert.match(log, /policy = "decline"/);
  });
}

test("category policies support configuration, environment, CLI precedence, and source reporting", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "cdx category config "));
  const config = path.join(workspace, "config.json");
  await writeFile(config, JSON.stringify({ approval: "decline", approvalMcp: "accept", approvalCommand: "decline" }));
  const result = invoke(workspace, ["--config", config, "--approval-mcp", "inherit", "--show-config"], { CDX_CONFIG: config, CDXCLI_APPROVAL_MCP: "accept-for-session", CDXCLI_APPROVAL_FILE: "accept" });
  assert.equal(result.status, 0, result.stderr);
  const shown = JSON.parse(result.stdout);
  assert.equal(shown.values.approvalMcp, "inherit");
  assert.equal(shown.sources.approvalMcp.source, "--approval-mcp");
  assert.equal(shown.values.approvalFile, "accept");
  assert.equal(shown.sources.approvalFile.source, "CDXCLI_APPROVAL_FILE");
  assert.equal(shown.values.approvalCommand, "decline");
  assert.equal(shown.sources.approvalCommand.source, config);
  await writeFile(config, JSON.stringify({ approvalPermissions: "bogus" }));
  const invalid = invoke(workspace, ["--config", config, "--show-config"], { CDX_CONFIG: config });
  assert.equal(invalid.status, 2);
  assert.match(invalid.stderr, /approvalPermissions.*must be inherit/);
});

test("auto-discovered category acceptance warns and CLI decline suppresses its warning", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "cdx category warning "));
  await mkdir(path.join(workspace, ".codex-cli"));
  await writeFile(path.join(workspace, ".codex-cli/config.json"), JSON.stringify({ approvalMcp: "accept" }));
  for (const override of [[], ["--approval-mcp", "decline"]]) {
    const result = invoke(workspace, ["--direct", "--new", ...override, "approval case:elicitation"]);
    assert.equal(result.status, 0, result.stderr);
    if (override.length) assert.doesNotMatch(result.stderr, /warning: new thread uses approvalMcp/);
    else assert.match(result.stderr, /warning: new thread uses approvalMcp=accept/);
  }
});

test("broker rejects invalid category policies before starting a turn", async (t) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "cdx invalid category "));
  t.after(() => invoke(workspace, ["--broker", "stop"]));
  const started = invoke(workspace, ["--broker", "start"]);
  assert.equal(started.status, 0, started.stderr);
  const result = await new Promise((resolve, reject) => {
    const socket = net.createConnection(path.join(workspace, "broker.sock"));
    let buffer = "";
    socket.setEncoding("utf8");
    socket.setTimeout(5000, () => socket.destroy(new Error("broker validation timed out")));
    socket.on("error", reject);
    socket.on("connect", () => socket.write(`${JSON.stringify({ version: 1, type: "run", cwd: workspace, prompt: "do not start", new: true, approval: "decline", approvalMcp: "bogus", timeout: 5 })}\n`));
    socket.on("data", (chunk) => { buffer += chunk; });
    socket.on("end", () => resolve(JSON.parse(buffer.trim())));
  });
  assert.equal(result.code, "INVALID_REQUEST");
  assert.match(result.message, /invalid broker approvalMcp mode/);
  const trace = await readFile(path.join(workspace, "trace.jsonl"), "utf8");
  assert.doesNotMatch(trace, /"method":"turn\/start"/);
});
