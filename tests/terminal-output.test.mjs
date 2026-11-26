import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const root = path.resolve(new URL("..", import.meta.url).pathname);

test("real terminal preserves assistant messages with and without tee", (t) => {
  if (process.platform === "win32") return t.skip("requires a Unix pseudo-terminal");
  if (spawnSync("python3", ["--version"]).error?.code === "ENOENT") return t.skip("requires Python 3");
  const result = spawnSync("python3", ["-c", String.raw`
import os, pty, select, shlex, subprocess, sys, tempfile, time
from pathlib import Path
root = Path(sys.argv[1])

def screen(raw):
    text = raw.decode(errors='replace')
    rows, col, i = [''], 0, 0
    while i < len(text):
        if text.startswith('\x1b[2K', i):
            rows[-1] = ''
            i += 4
            continue
        c = text[i]
        i += 1
        if c == '\r':
            col = 0
        elif c == '\n':
            rows.append('')
            col = 0
        else:
            row = rows[-1]
            rows[-1] = row.ljust(col) + c + row[col + 1:]
            col += 1
    return '\n'.join(rows)

for transport in ['--direct', '--broker']:
    for agentic in ['false', 'true']:
        for piped in [False, True]:
            with tempfile.TemporaryDirectory(prefix='hiai-pty-', dir='/tmp') as workspace:
                base = [str(root / 'bin/codex-cli'), '--cwd', workspace,
                        '--codex', str(root / 'tests/fixtures/fake-codex.mjs'),
                        '--broker-socket', workspace + '/broker.sock', '--timeout', '5']
                command = shlex.join(base + [transport, '--new', '--agentic-error-code', agentic,
                    '--progress', 'true', '--verbosity', 'low', '--prompt', 'agentic achieved plain commentary'])
                if piped:
                    command += ' | tee ' + shlex.quote(workspace + '/output.txt')
                master, slave = pty.openpty()
                child = subprocess.Popen(['bash', '-c', 'set -o pipefail; ' + command],
                    stdin=subprocess.DEVNULL, stdout=slave, stderr=slave, cwd=workspace)
                os.close(slave)
                raw = b''
                deadline = time.monotonic() + 12
                try:
                    while time.monotonic() < deadline:
                        if select.select([master], [], [], .2)[0]:
                            try:
                                data = os.read(master, 65536)
                            except OSError:
                                break
                            if not data:
                                break
                            raw += data
                    code = child.wait(timeout=2)
                    assert code == 0, (transport, agentic, piped, code, raw)
                    assert 'I am checking the tests.' in screen(raw), (transport, agentic, piped, raw)
                    if piped:
                        assert b'\x1b[2K' not in raw, ('spinner must stay disabled through tee', raw)
                        assert 'I am checking the tests.' in Path(workspace + '/output.txt').read_text()
                    else:
                        assert b'Codex is working' in raw, 'TTY waiting spinner should still run'
                finally:
                    os.close(master)
                    if child.poll() is None:
                        child.kill()
                        child.wait()
                    if transport == '--broker':
                        subprocess.run(base + ['--broker', 'stop'], cwd=workspace, capture_output=True, timeout=10)
print('8 terminal/transport/output combinations passed')
`, root], { encoding: "utf8", timeout: 120000 });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /8 terminal\/transport\/output combinations passed/);
});
