# CDX-30 Approval Category Policies

Support separate policies for protocol approval families while retaining the
existing global `approval` policy as a fallback.

| Category | CLI option | JSON key | Requests |
| --- | --- | --- | --- |
| command | `--approval-command` | `approvalCommand` | Command execution and legacy exec approvals |
| file | `--approval-file` | `approvalFile` | File changes and legacy patch approvals |
| permissions | `--approval-permissions` | `approvalPermissions` | Additional permission grants |
| mcp | `--approval-mcp` | `approvalMcp` | MCP elicitations, including browser consent |

Each category accepts `inherit`, `decline`, `accept`, or `accept-for-session`.
The default is `inherit`. Within each setting, existing configuration precedence
applies: CLI overrides environment, which overrides layered configuration.
After resolving those settings, a category policy overrides the global policy
regardless of option order. Explicit `inherit` removes a lower-layer category
override and uses the resolved global policy. `--interactive` takes precedence
over automatic policies and continues to prompt.

Environment variables follow the existing convention, for example
`CDXCLI_APPROVAL_MCP`. Settings participate in source-aware `--show-config`,
debug output, existing project-configuration warnings, and Bash completion.

Both direct/socket handlers and the broker use one classifier and policy
resolver. Legacy approvals map to command or file; unknown approval families
are recorded as `other` and use the global policy. Unsupported non-approval
requests remain denied. Classification describes the protocol family, not the
risk or effects of an individual tool call. MCP forms requiring actual data
and device verification retain their existing requirements.

Broker requests validate and forward category settings. A capability guard
prevents older brokers from silently ignoring non-inherited overrides. Policies
apply to the current invocation, including reattachment. Audit entries include
category, effective policy, and actual decision; no form content is logged.

Validation covers classification, fallback, inheritance reset, configuration
precedence and warnings, CLI validation, Bash completion, transport behavior,
legacy mappings, audit records, and stale-broker rejection.
