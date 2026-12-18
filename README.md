# Author Agent

Draft a brand-new Cinatra agent extension from one description of what it should do, and file the draft as an agent creation proposal. The chat assistant does not draft agents itself: when a person asks it for a new agent, it confirms the request and starts this agent. The draft is shown on the run's publish card; only when the person releases it is it filed, reviewed by the platform, and decided by an administrator.

## Works with

- The Cinatra chat assistant, which starts this agent for a confirmed request
- `@cinatra-ai/extension-authoring-skill`, the drafting knowledge this agent declares as its skill dependency
- The Cinatra agent creation review and approvals screen, which receive the filed proposal

## Capabilities

- Draft a new Cinatra agent extension (`kind: agent`): its package file and its flow, from a free-form request
- Accept `spec` (the request) and an optional `packageSlug`
- Show the drafted agent's name and purpose on the run's publish card before anything is filed
- File the draft as an agent creation proposal through the platform, after the person releases it
- Install: ships with Cinatra as a system extension; it needs `@cinatra-ai/extension-authoring-skill` installed
- Configure: no credentials required; the agent runs through the platform model bridge
- Troubleshoot: if a draft is refused, the run names the reason (not a typed draft, not an agent, or a skill inside the agent package); if the proposal is rejected, ask the chat again with the rejection reason
