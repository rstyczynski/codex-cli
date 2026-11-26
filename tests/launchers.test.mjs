import assert from "node:assert/strict";
import { chmod, copyFile, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import test from "node:test";

const root = path.resolve(new URL("..", import.meta.url).pathname);
const cdx = path.join(root, "bin/cdx");
const hiai = path.join(root, "bin/hiai");
const fakeCodex = path.join(root, "tests/fixtures/fake-codex.mjs");

function invokeHiai(workspace, args, { env = {}, input } = {}) {
  const brokerAction = ["start", "status", "stop", "threads"].includes(args[0]) ? args[0] : undefined;
  const remaining = brokerAction ? args.slice(1) : args;
  return spawnSync(hiai, [
    ...(brokerAction ? [brokerAction] : []),
    "--cwd", workspace,
    "--codex", fakeCodex,
    "--broker-socket", path.join(workspace, "broker.sock"),
    ...remaining,
  ], {
    encoding: "utf8",
    timeout: 10000,
    input,
    env: { ...process.env, ...env },
  });
}

test("hiai launcher selects broker agentic mode and preserves arguments", async (t) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "codex hiai launcher "));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  const launcher = path.join(workspace, "hiai");
  const fakeCli = path.join(workspace, "codex-cli");
  await copyFile(path.join(root, "bin/hiai"), launcher);
  await writeFile(fakeCli, [
    "#!/usr/bin/env node",
    "process.stdout.write(JSON.stringify(process.argv.slice(2)));",
    "",
  ].join("\n"), "utf8");
  await chmod(launcher, 0o755);
  await chmod(fakeCli, 0o755);

  const result = spawnSync(launcher, ["--new", "sudo whoami", "--timeout", "10", "--approval", "accept"], {
    encoding: "utf8",
    timeout: 10000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [
    "--broker", "--new", "sudo whoami", "--timeout", "10", "--approval", "accept", "--agentic-error-code", "--current-thread-details",
  ]);

  const action = spawnSync(launcher, ["status", "--cwd", "/workspace"], {
    encoding: "utf8",
    timeout: 10000,
  });
  assert.equal(action.status, 0, action.stderr);
  assert.deepEqual(JSON.parse(action.stdout), ["--broker", "status", "--cwd", "/workspace", "--agentic-error-code", "--current-thread-details"]);
});

test("package installs hiai through its broker launcher", async () => {
  const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  assert.equal(packageJson.bin.hiai, "bin/hiai");
});

test("cdx and hiai expose the shared version without starting Codex", () => {
  for (const command of [cdx, hiai]) {
    const result = spawnSync(command, ["--version"], { encoding: "utf8", timeout: 10000 });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "codex-cli 1.2.1\n");
    assert.equal(result.stderr, "");
  }
});

test("hiai enables agentic exits and accepts broker approval requests end to end", async (t) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "codex hiai approval "));
  t.after(() => {
    invokeHiai(workspace, ["stop"]);
    return rm(workspace, { recursive: true, force: true });
  });
  await chmod(fakeCodex, 0o755);

  let result = invokeHiai(workspace, ["start"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /broker started/);

  result = invokeHiai(workspace, [
    "--new", "--thread-set-name", "Hiai current thread", "--approval", "accept-for-session", "agentic achieved approve through hiai",
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(JSON.parse(result.stderr.trim().split("\n").at(-1)).summary, "goal complete");
  assert.match(result.stderr, /approval requested for echo approved; acceptForSession/);

  result = invokeHiai(workspace, ["--current-thread"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "thread_id: thread-1\nlabel: Hiai current thread\n");

  result = invokeHiai(workspace, ["--new", "--current-thread"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "thread_id: thread-2\nlabel: -\n");

  for (const [prompt, code] of [["agentic achieved", 0], ["agentic not achieved", 1]]) {
    result = invokeHiai(workspace, ["--new", `${prompt} plain commentary`]);
    assert.equal(result.status, code, result.stderr);
    assert.equal(result.stdout, "I am checking the tests.\n");
    const contract = JSON.parse(result.stderr.trim().split("\n").at(-1));
    assert.equal(contract.agentic_exit_code, code);
    assert.equal(contract.goal_achieved, code === 0);
    assert.doesNotMatch(result.stderr, /I am checking/);
  }

  result = invokeHiai(workspace, ["--new", "--interim", "false", "agentic achieved plain commentary"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(JSON.parse(result.stderr.trim().split("\n").at(-1)).agentic_exit_code, 0);

  result = invokeHiai(workspace, ["--new", "agentic not achieved"]);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(JSON.parse(result.stderr.trim().split("\n").at(-1)).summary, "goal incomplete");

  result = invokeHiai(workspace, ["--new", "agentic custom success one"]);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(JSON.parse(result.stderr.trim().split("\n").at(-1)).summary, "observed failing condition");
});

test("hiai prompts auto-start once, reuse the broker, and rejoin after stop", async (t) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "hiai-auto-"));
  const traceFile = path.join(workspace, "trace.jsonl");
  const options = { env: { FAKE_CODEX_TRACE: traceFile, FAKE_CODEX_RESUME_THREADS: "1" } };
  const call = (...args) => invokeHiai(workspace, args, options);
  t.after(() => { call("stop"); return rm(workspace, { recursive: true, force: true }); });
  let result = call("agentic achieved first prompt");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(JSON.parse(result.stderr.trim().split("\n").at(-1)).summary, "goal complete");
  assert.match(result.stderr, /broker started/);
  const first = JSON.parse(call("status").stdout);
  const statePath = path.join(workspace, ".codex-cli/codex-cli.json");
  const saved = JSON.parse(await readFile(statePath, "utf8"));
  result = call("--prompt", "agentic achieved follow-up");
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /broker (?:started|already running)/);
  assert.equal(JSON.parse(call("status").stdout).instanceId, first.instanceId);
  assert.equal(call("stop").status, 0);
  result = invokeHiai(workspace, ["--stdin"], { ...options, input: "agentic achieved after stop" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /broker started/);
  assert.match(result.stderr, /rejoining saved thread thread-1/);
  assert.equal(JSON.parse(await readFile(statePath, "utf8")).threadId, saved.threadId);
  assert.notEqual(JSON.parse(call("status").stdout).instanceId, first.instanceId);
  const trace = (await readFile(traceFile, "utf8")).trim().split("\n").map(JSON.parse);
  assert.equal(trace.filter((entry) => entry.method === "initialize").length, 2);
  assert.equal(trace.filter((entry) => entry.method === "thread/start").length, 1);
  assert.equal(trace.filter((entry) => entry.method === "turn/start").length, 3);
});

test("hiai status, stop, thread lookup, and completion never start a missing broker", async (t) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "hiai-read-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  const cases = [
    { args: ["status"], status: 1 },
    { args: ["stop"], status: 0 },
    { args: ["threads"], status: 70 },
    { args: ["--completion-threads", "--completion-thread-query", "thread"], status: 0 },
    { args: ["--bash_completion"], status: 0 },
    { args: ["--show-config"], status: 0 },
  ];
  for (const entry of cases) {
    const result = invokeHiai(workspace, entry.args);
    assert.equal(result.status, entry.status, result.stderr);
    assert.doesNotMatch(result.stderr, /broker started/);
    assert.deepEqual(await readdir(workspace), [], `read-only command created state: ${entry.args.join(" ")}`);
  }
});

test("hiai validates prompts and attachments before automatic startup", async (t) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "hiai-invalid-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  for (const args of [[], ["--image", path.join(workspace, "missing.png"), "inspect image"]]) {
    const result = invokeHiai(workspace, args);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stderr, /broker started/);
    assert.deepEqual(await readdir(workspace), []);
  }
});

test("concurrent first hiai prompts start one broker and retain the busy policy", async (t) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "hiai-race-"));
  const traceFile = path.join(workspace, "trace.jsonl");
  t.after(() => { invokeHiai(workspace, ["stop"]); return rm(workspace, { recursive: true, force: true }); });
  const runs = [1, 2].map(() => new Promise((resolve, reject) => {
    const child = spawn(hiai, ["--cwd", workspace, "--codex", fakeCodex, "--broker-socket", path.join(workspace, "broker.sock"), "--timeout", "5", "agentic achieved slow first prompt"], {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, FAKE_CODEX_TRACE: traceFile },
    });
    let stdout = ""; let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("exit", (status) => resolve({ status, stdout, stderr }));
  }));
  const results = await Promise.all(runs);
  assert.ok(results.some((result) => result.status === 0), JSON.stringify(results));
  for (const result of results) assert.ok([0, 75].includes(result.status), result.stderr);
  const trace = (await readFile(traceFile, "utf8")).trim().split("\n").map(JSON.parse);
  assert.equal(trace.filter((entry) => entry.method === "initialize").length, 1);
  assert.equal(trace.filter((entry) => entry.method === "turn/start").length, results.filter((result) => result.status === 0).length);
});
