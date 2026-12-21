# Codex subagents — how Codex handles delegation

> Source: OpenAI Codex docs (`developers.openai.com/codex/concepts/subagents`,
> configuration reference) and `openai/codex` source on `main`:
> `codex-rs/core/src/tools/handlers/multi_agents_spec.rs`,
> `multi_agents.rs`, `multi_agents/spawn.rs`, `multi_agents_v2/spawn.rs`,
> `multi_agents_common.rs`, `thread_spawn.rs`.
> Purpose: compare Codex's delegation model with Mera's `@mera/agent-runtime` tool loop.

## 1. Delegation is a tool call, not a separate loop

The model decides to delegate by calling normal tools. Codex exposes two tool
generations:

- **v1 (`multi_agent_v1` namespace):** `spawn_agent`, `send_input`,
  `wait_agent`, `resume_agent`, `close_agent`.
- **v2 (current models / `features.multi_agent_v2`):** `spawn_agent`,
  `send_message`, `followup_task`, `wait_agent`, `list_agents`,
  `interrupt_agent` (plus `stop_agent` in recent source).

`spawn_agent` does not run the child inside the tool call. It creates a new
agent thread through `AgentControl` / `thread_spawn::spawn`, submits the initial
task to it, and returns immediately with `agent_id` / `task_name` (and
`nickname`). The parent model keeps working and calls `wait_agent` only when it
needs results.

## 2. Spawn inputs

`spawn_agent` accepts:

- `message` (or structured `items`: text, image, audio, skill, mention);
- `agent_type` (optional role: built-in `default`, `worker`, `explorer`, or a
  custom TOML agent from `.codex/agents/` / `~/.codex/agents/`);
- model overrides: `model`, `reasoning_effort`, `service_tier`;
- `fork_turns` (v2, `all` by default or `none`; v1 uses boolean `fork_context`,
  default false / fresh context);
- `task_name` (v2, becomes a canonical path such as `/root/task1/task_3`);
- optionally `environment_ids` (limit child environments).

A custom agent file requires `name`, `description`, and
`developer_instructions`. It can set model settings and narrow capabilities
(disable shell/apps/plugins/skills/request-permissions), but it **cannot**
override the parent's sandbox, approval policy, model provider, MCP servers, or
service tier.

## 3. What a child inherits

`thread_spawn::prepare` starts from the parent turn's effective config and
inherits runtime-only state such as provider, approval policy, sandbox, cwd,
environments, and plugin/MCP setup. Role/agent-type config is layered on top.

Child configuration resolution order for model/reasoning:

1. explicit spawn argument;
2. `[agents]` defaults (`default_subagent_model`,
   `default_subagent_reasoning_effort`);
3. parent value.

With `fork_turns = "all"` the child gets a copy/fork of the parent thread
history; `none` starts with only the delegated prompt. Full history helps the
child understand instructions, but increases token cost.

## 4. Waiting, steering, and result delivery

- `wait_agent` waits for a mailbox update / final status. The wait is bounded
  (source default is 30 s; v1 can wait on selected targets, v2 waits on any live
  agent's mailbox update and ends early on new user input). The tool
  description explicitly tells the model to call it **sparingly**, only when
  blocked on the result, and to do non-overlapping work while the child runs.
- A child's final answer is delivered back to the parent as a completion
  notification / message. The parent collects requested results and returns a
  consolidated answer.
- v2 supports richer collaboration: `send_message` queues a message without
  triggering a turn; `followup_task` sends a new task and triggers a turn (idle
  or at message boundaries); `interrupt_agent` stops the current turn while
  keeping the agent available; `list_agents` lists live agents in the thread
  tree. Task-path hierarchy scopes who can talk to whom.
- v1 `send_input` can interrupt immediately or queue input; `resume_agent`
  reopens a closed agent; `close_agent` closes its descendants and frees a
  concurrency slot.

## 5. Limits and safety

- `[agents] enabled` defaults to true; set false to remove multi-agent tools.
- `agents.max_concurrent_threads_per_session` caps open child threads
  (excluding the primary); Codex chooses a default based on the model.
- v1 has `max_depth` (default 1, so children cannot spawn); v2 prompt/tool
  behavior allows children to spawn their own subagents and uses task paths to
  organize the tree.
- Local subagents share the parent's working tree; parallel write-heavy work
  can conflict. Docs recommend parallel read-heavy work (exploration, tests,
  triage, summarization) and disjoint write sets for edits.
- Approvals can surface from inactive threads in interactive mode; in
  non-interactive flows a missing approval fails the action and the error is
  surfaced to the parent workflow.
- The model is instructed not to spawn subagents unless the user or an
  applicable `AGENTS.md` / skill explicitly asks for subagents, delegation, or
  parallel agent work. It should plan first, keep the critical path local,
  delegate bounded sidecar tasks, avoid duplicate work, and review integrated
  changes.

## 6. Mapping to Mera `@mera/agent-runtime`

Current Mera state:

- `SubAgentTransport` is a runtime port (`RuntimeTransports.subAgent`) with
  `execSubAgent(request, context)`. `createSubAgentTool(transport, options)`
  exposes it as a normal `ToolDefinition`, so a child still runs through
  `handle_tool_call` / `handle_tool_call_batch` and blocks the parent call
  until it finishes.
- Tool execution receives `ToolExecuteContext` (`call` + `ToolRunContext`).
  The sub-agent request carries `task`, optional `context`, optional `agentId`,
  `depth = (origin.depth ?? 0) + 1`, and `parent` ids (`operationId`,
  `conversationId`, `agentId`, `agentName`, `toolCallId`). Calls past `maxDepth`
  (default 1, so children cannot spawn) throw before the transport is called.
- The host adapter owns the child runtime, model selection, operation state and
  lineage; a child turn must set its `origin.depth` to `request.depth` for the
  nesting guard to work.
- A full Codex-style async `spawn_agent` / `wait_agent` flow still needs a
  persistent operation/thread store (separate child `AgentState`, mailbox,
  operation ids). The runtime already supports pending tool results through
  `resumeAsyncTool`; the durable store belongs to the host/transport layer.
