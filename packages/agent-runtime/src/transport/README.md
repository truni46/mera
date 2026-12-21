# Transport

The host/port seam lives in `../core/ports.ts`:

- `AgentRuntimeHost` — `operation`, `transports`, optional `lifecycle`
- `RuntimeTransports` — `llm`, `tools`, `context`, `compression`, `stream`,
  `subAgent`
- `LLMTrace`, retry policies, lifecycle hooks

The runtime stays independent of DB/HTTP/OTel; the server adapters live in
`apps/server/src/integrations/agent-runtime/`.

## Why this folder is only a README

Ports were added directly to `core/ports.ts` while the runtime has a single
server host, avoiding a second module layer with no second consumer.

## When to expand it

Revisit a dedicated transport package/folder when Mera adds another host or
durable external execution:

- browser/desktop or device-local agent loops
- external sub-agent queues and a persistent operation store
- shared operation state across hosts

Keep new port interfaces in `core/ports.ts` until that move is deliberate.
