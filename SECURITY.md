# Security

## Reporting a vulnerability

Please report suspected vulnerabilities **privately** via GitHub's
[private vulnerability reporting](https://github.com/TeFuirnever/dsh-context-mode-pure/security/advisories/new)
rather than a public issue.

## Scope and posture

- The plugin runs **locally** inside DeepSeek Harness. It starts context-mode's
  MCP server and maps DSH tool calls onto context-mode's hook; it adds no network
  service of its own and no telemetry.
- Stored tool output lives under your DSH home (`~/.dsh/context-mode` by default),
  separate from any other context-mode install. Treat that directory as sensitive:
  it can contain excerpts of your tool output.
- The plugin depends on [context-mode](https://github.com/mksglu/context-mode)
  (Elastic License 2.0). Vulnerabilities in context-mode itself belong upstream;
  this repo tracks upstream releases via Dependabot.
- Installing any DSH plugin runs third-party code with your permissions. Review
  the source before installing, as with any plugin.
