# Changelog

## 1.2.1

- Stream ordinary assistant progress messages to stdout in agentic mode. Write
  the validated final agentic result as one JSON line to stderr and preserve
  its exit code. Raw `--json` protocol events remain on stdout.
- Keep terminal progress messages visible: pause spinner redraws while an
  assistant message streams, separate messages with newlines, and disable the
  spinner when either output stream is redirected, including through `tee`.
- Synchronize automation and contract documentation with the stdout/stderr
  behavior; update readiness examples to preserve live output and add approval
  category and thread-scope examples. Correct stale documentation links.
- Refresh the broker banner version assertion and make the clipboard reattach
  fixture delay explicit so runtime probes cannot race its completion.
- Correct the medium-verbosity regression test to require concise command,
  file-change, and tool milestones while excluding detailed payloads.
- Update output documentation and the agentic exit-code example; add terminal
  regression coverage for direct and broker modes with and without `tee`.

## 1.2.0

- Auto-start a missing workspace broker for validated `hiai` and explicit
  `--broker` prompts, and rejoin the saved conversation after stop/restart.
  Serialize concurrent first-prompt startup; keep status, stop, thread
  lookup/listing, and completion from starting brokers.

- CDX-22: detect Codex runtime changes before broker prompts and explicit
  starts; serialize an idle-only broker restart and rejoin the saved thread
  without replaying prompts. Record executable/version/fingerprint in status
  and metadata; preserve active turns and fail closed on version-probe errors.

- Add command, file, permissions, and MCP approval policies through CLI,
  environment, and JSON configuration. Preserve the global approval fallback
  and interactive prompts; support explicit inheritance reset, source
  reporting, audit categories, completion, and older-broker detection.

## 1.1.7

- Apply approval policies to MCP elicitations (including browser consent),
  permission grants, and legacy approvals using the correct response schemas.
  Add interactive JSON form input, preserve actual methods in broker JSON
  output, and report when an existing broker needs restarting.

## 1.1.6

- Treat repository `threadParams` defaults as creation-only. They now apply to
  the next new thread (including `model_reasoning_effort`) and are ignored for
  saved-thread follow-ups; explicit raw thread parameters remain guarded by
  `--new`.

## 1.1.5

- Make `verbosity: "medium"` useful for repository defaults: render concise
  command, file-change, and tool milestones alongside reasoning and plans.
  Keep command output, diffs, and tool payloads at `high`; approval decisions
  continue to be reported whenever they are handled.

## 1.1.4

- Animate the terminal progress spinner while a Codex turn is quiet. The
  indicator now remains visibly alive in VS Code and other interactive
  terminals without misrepresenting timer redraws as model progress.

## 1.1.3

- Add `--threads-scope all|workspace|session` to broker thread listings. Keep
  `all` as the backward-compatible default; `workspace` includes threads whose
  working directory is the broker workspace or a child directory, while
  `session` includes only threads created or used by the current broker process.

## 1.1.2

- Prevent macOS Bash 3.2 completion callbacks with an absent `COMP_CWORD` from
  indexing `COMP_WORDS`. `hiai --thread-switch <Tab>` now returns quietly when
  Bash supplies that incomplete context instead of printing repeated
  `bad array subscript` errors.
- Correct `hiai` broker-action examples and recovery guidance: because `hiai`
  already selects broker mode, use `hiai start`, `hiai stop`, or `hiai threads`
  rather than adding a second `--broker` flag.

## 1.1.1

- Recognize the upstream response that a selected model requires a newer Codex
  CLI and append an actionable recovery command: update Codex, stop the stale
  `hiai` broker, and rerun. This prevents a GPT-6 Astra compatibility failure
  from being mistaken for a bad model selection or broken thread.

## 1.1.0

- Make thread targeting deterministic and script-safe across broker and socket
  transports and across CLI, environment, and JSON-configuration sources:
  `--thread` is always one-off, while `--thread-switch` persists only after a
  completed turn. Treat `thread`, `threadSwitch`, and `new` as one
  precedence-aware, mutually exclusive mode family. Explicit missing or
  ambiguous selectors never create a thread.
- Define the full displayed selector label as the normalized native name, or
  normalized preview when unnamed; resolve in stable order—full UUID, exact
  displayed label, unique UUID prefix, then unique displayed-label fragment—and
  recommend full UUIDs for automation.
- Advertise and require broker support for native thread naming before applying
  `--thread-set-name`, and delay name mutation until selector, capability, and
  active-turn validation has succeeded. Persist a completed `--thread-switch`
  before applying a combined label update, so a later naming failure does not
  discard the selected current thread.
- Make thread completion side-effect-free and shell-safe: reuse the command's
  implicit workspace, never start a broker, search the complete active and
  archived catalog only for a non-empty typed fragment, cache it for 30
  seconds, and show a delayed spinner during a bounded ten-second first lookup.
  Keep shared-prefix labels safe across repeated Tab presses as one quoted
  argument, preserve UUID-prefix completion, and suggest deduplicated, quoted
  displayed labels for thread selectors without substituting IDs. Strip
  codex-cli's internal agentic-result contract from fallback previews.
- Normalize legacy backslash-escaped thread values before lookup, so an older
  copied candidate still resolves its exact native label after being quoted.
- Omit non-addressable Codex sub-agent threads from selector completion and
  explain parent-thread selection for an explicitly supplied sub-agent UUID.

- Add `--thread-set-name NAME` to set a native Codex thread name for a new,
  one-off, switched, or saved-current broker thread. Thread selectors and Bash
  completion accept labels, label fragments, UUIDs, and UUID prefixes.

- Make retained broker diagnostics opt-in with `--diagnostics`, so ordinary
  request failures retain only their direct error message.

- Add `--current-thread` for machine-readable access to a workspace's saved
  Codex thread ID, and `<thread_id>` prompt expansion at the precise
  input location. Broker expansion honors the invoking client's explicit
  `--state` file through a capability-gated value rather than a broker-side
  filesystem path.
- Make `hiai --current-thread` human-readable as well: it prints the saved
  `thread_id` and the current native label, while `codex-cli --current-thread`
  remains UUID-only for scripts. Combine it with `--thread SELECTOR` to inspect
  a different thread read-only, or with `--new` to create and print an empty
  current thread without starting a turn. A broker restart transparently
  replaces that no-turn placeholder on the next prompt.
- Complete `--thread` from IDs available through an already-running broker,
  without starting one or emitting completion-time diagnostics.

## 1.0.13

- Recognize retained broker diagnostics for an incompatible upstream Codex
  model cache and provide a concise cache-rebuild recovery instruction without
  mutating global Codex state.

- Decline MCP elicitation requests with the protocol-required
  `{ "action": "decline" }` response across direct and broker transports,
  rather than treating them as command-approval requests.

## 1.0.12

- Preserve an append-only workspace procedure transcript and a crash record for
  active broker procedures interrupted by an app-server or broker-process loss.
- Rejoin the saved Codex thread after every broker restart instead of silently
  opening a replacement conversation; stop with retained recovery evidence if
  the app-server cannot resume it.
- Print the former thread ID and an explicit recovery command when a procedure
  crashes.

## 1.0.11

- Let every Boolean option accept an optional, case-insensitive value: `true`/`false`, `on`/`off`, `1`/`0`, or `yes`/`no`.
- Add Bash completion for Boolean values, including `--interim false`, `--interim off`, `--interim 0`, and `--interim no`.

## 1.0.10

- Reduced default interim noise: `low` now shows assistant updates only, `medium` adds concise reasoning and plans, and raw operational activity is reserved for `high` verbosity.
- Resume the event-driven progress spinner after visible interim output when subsequent activity is hidden.

## 1.0.9

- Resolve an implicit broker workspace to the Git root, or to the user's home directory when invoked outside a Git worktree. An explicit `--cwd` is preserved.

## 1.0.8

- Render live agentic contract messages as their user-facing summaries instead of exposing raw JSON on a normal terminal.

## 1.0.7

- Added `--version` for `codex-cli`, `cdx`, and `hiai`.
- Added default-on `--interim` activity output driven by real Codex and broker events.
- Decoupled `--agentic-error-code` from interim output and JSON event streaming.

## 1.0.6

- Added a terminal-only welcome banner that shows the installed `codex-cli` version.
- Made the progress spinner advance only when Codex or the broker sends an event.

## 1.0.5

- Added support for all app-server approval request methods, including file-change approvals.

## 1.0.4

- Documented the remaining need for transport-wide interactive approval coverage.

## 1.0.3

- Made `--interactive` fail before a turn starts when no terminal is available, instead of silently declining approval and user-input requests.

## 1.0.2

- Allowed a completed agentic run to use explicit exit code `1` when the prompt assigns that code to an observed result.

## 1.0.1

- Made `hiai` enable `--agentic-error-code` by default so its process status reflects the validated agentic result.

## 1.0.0

- Introduced `codex-cli`, a local Codex app-server client for shell automation.
- Added persistent workspace brokers with start, status, stop, and thread-list commands; saved-thread selection; one-turn-at-a-time coordination; and automatic recovery when an implicitly saved broker thread becomes stale.
- Added direct standard-I/O and existing app-server socket transports alongside broker mode, including Windows named-pipe support where applicable.
- Added the `codex-cli`, `cdx`, and `hiai` launchers, Bash completion, and model completion backed by Codex's local catalog cache.
- Added positional, `--prompt`, and standard-input prompts; reusable thread state; `--new`, explicit `--thread`, model selection, and interrupt handling.
- Added structured client configuration: layered home, Git-root, and directory JSON files; `CDXCLI_*` environment overrides; explicit config overlays; and raw thread/turn parameter objects.
- Added safe local image attachments and clipboard prompt actions, with input validation, owner-restricted temporary files, and cleanup.
- Added approval automation, audit logs, and terminal handling of Codex approval and structured user-input requests.
- Added human verbosity levels, progress display, JSONL protocol output, timeout/error diagnostics, and validated agentic result contracts that map prompt outcomes to shell exit statuses.
- Added runnable examples, security-focused validation, and the initial README/quick-start documentation.
