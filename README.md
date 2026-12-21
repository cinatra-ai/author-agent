# Author Agent

Draft a brand-new Cinatra agent extension from one description of what it should do, and file the draft as an agent creation proposal. The chat assistant does not draft agents itself: when a person asks it for a new agent, it confirms the request and starts this agent. The run's publish card shows the whole draft as one text, the package name and description included; only when the person releases it is that same text filed (the platform refuses any other), reviewed by the platform, and decided by an administrator.

## Works with

- The Cinatra chat assistant, which starts this agent for a confirmed request
- `@cinatra-ai/extension-authoring-skill`, the drafting knowledge this agent declares as its skill dependency
- The Cinatra agent creation review and approvals screen, which receive the filed proposal

## Capabilities

- Draft a new Cinatra agent extension (`kind: agent`): its package file and its flow, from a free-form request
- Accept `spec` (the request) and an optional `packageSlug`
- Show the whole draft (package file and flow) as one text on the run's publish card before anything is filed
- File exactly the released draft text as an agent creation proposal through the platform
- Install: it needs `@cinatra-ai/extension-authoring-skill` installed
- Configure: no credentials required; the agent runs through the platform model bridge
- Troubleshoot: if a draft is refused, the run names the reason (not a typed draft, not an agent, or a skill inside the agent package); if the proposal is rejected, ask the chat again with the rejection reason
