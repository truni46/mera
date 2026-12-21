# Transport (coming soon)

This folder is a placeholder for the LobeHub-style transport layer:

- `AgentRuntimeHost` and `RuntimeTransports`
- `LLMTransport`, `ToolTransport`, `StreamTransport`
- `LifecycleSink`, `CompressionTransport`

## Why it is empty now

`@mera/agent-runtime` currently runs on a single host (`apps/server`). The runtime takes its dependencies directly (`model`, `tools`, `onEvent`, optional `compress`), so a multi-port transport layer would add indirection without a second host to justify it.

## When to implement it

Add this layer only when Mera expands to multi-host execution, for example:

- agent loop running in the browser or desktop app
- local/device runtime with tools executed outside the server
- long-running async tools, external sub-agents, or operation stores shared across hosts

At that point, move host-specific ports into this folder and inject host adapters there. Until then, keep the direct-dependency API in `core/`.
