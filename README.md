# Author Agent

Describe the agent you want in chat. The chat assistant confirms your request and starts the Author Agent, which drafts the new agent.

On the Author Agent’s own **Review the draft** screen, you see the name, what the agent does, its steps, the agents and connectors it uses, and what it may change outside Cinatra. The screen describes the finished draft in plain words.

**Send to the administrator** files the complete draft exactly as written. The run ends with “The draft was sent to the administrator.” Cinatra reviews the proposal and an administrator decides whether to approve it. **Do not send** ends the run without filing anything. Cinatra refuses an unclear answer, and the screen keeps waiting.

## Works with

- The Cinatra chat assistant, which starts this agent for a confirmed request
- `@cinatra-ai/extension-authoring-skill`, the drafting knowledge this agent declares as its skill dependency
- The Cinatra agent creation review and approvals screen, which receive the filed proposal

## Capabilities

- Draft a new Cinatra agent extension (`kind: agent`): its package file and its flow, from a free-form request
- Accept `spec` (the request) and an optional `packageSlug`
- File the package file and flow together as one proposal only if you choose to send it
- Install: it needs `@cinatra-ai/extension-authoring-skill` installed
- Configure: no credentials required; the agent runs through the platform model bridge
- Do not stop the run at the review screen: a run stopped there cannot be resumed. Start a new run instead
- Troubleshoot: if a draft is refused, the run names the reason (not a typed draft, not an agent, or a skill inside the agent package); if the proposal is rejected, ask the chat again with the rejection reason
