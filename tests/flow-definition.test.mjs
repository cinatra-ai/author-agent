// The definition this agent ships: which flow it is, which steps it has, what each
// step calls, what its start step asks a person, what the run ends on and how the
// steps are connected. A change of the flow changes this file in the same pull request.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const oas = JSON.parse(readFileSync(join(root, "cinatra/oas.json"), "utf8"));
const refs = oas.$referenced_components;
const cinatra = oas.metadata.cinatra;
const titlesAndTypes = (list) => Object.fromEntries(list.map((entry) => [entry.title, entry.type]));
const stepsOf = (type) => Object.entries(refs).filter(([, step]) => step.component_type === type);

// The connections as sorted text, so that their place in the file does not count.
const dataWires = oas.data_flow_connections
  .map((c) => `${c.source_node.$component_ref}.${c.source_output} > ${c.destination_node.$component_ref}.${c.destination_input}`)
  .sort();
const controlWires = oas.control_flow_connections
  .map((c) => c.from_node.$component_ref + (c.from_branch ? "." + c.from_branch : "") + " > " + c.to_node.$component_ref)
  .sort();

test("the definition is an Agent Spec 26.1.0 flow that names this package", () => {
  assert.equal(oas.agentspec_version, "26.1.0");
  assert.equal(oas.component_type, "Flow");
  assert.equal(pkg.name, "@cinatra-ai/author-agent");
  assert.equal(cinatra.packageName, pkg.name);
});

// A flow inside this flow would be a step of its own here.
test("the flow has exactly these steps", () => {
  const types = Object.fromEntries(Object.entries(refs).map(([id, step]) => [id, step.component_type]));
  assert.deepEqual(types, {
    "start": "StartNode",
    "author": "ApiNode",
    "end": "EndNode",
    "propose": "ApiNode"
  });
});

// The model steps, each with the tools it is offered.
const MODEL_STEPS = {
  "author": {
    "tools": []
  }
};

test("the model steps call the application's model bridge under this agent's id and name no skill path", () => {
  const calls = stepsOf("ApiNode").filter(([, step]) => step.url.includes("/api/llm-bridge"));
  assert.deepEqual(calls.map(([id]) => id).sort(), Object.keys(MODEL_STEPS).sort());
  for (const [id, step] of calls) {
    assert.equal(step.url, "{{CINATRA_BASE_URL}}/api/llm-bridge");
    assert.equal(step.http_method, "POST");
    assert.equal(step.data.agent_id, "author-agent");
    assert.deepEqual(step.data.cinatra_llm, { preferredProvider: "openai", preferredModel: "gpt-5.5" });
    // The bridge finds the skill from the agent id; a path here would bypass that.
    assert.equal(step.data.skill_source_path, undefined);
    assert.deepEqual([...step.metadata.cinatra.tools].sort(), [...MODEL_STEPS[id].tools].sort());
    assert.deepEqual(step.data.toolbox_ids, MODEL_STEPS[id].toolbox_ids);
  }
});

// Every other call goes to a tool of the application. The whole request is recorded.
const TOOL_CALLS = {
  "propose": {
    "tool": "agent_creation_request_propose",
    "input": {
      "draft": "{{ draft }}"
    },
    "agent_run_id": "{{ agent_run_id }}"
  }
};

test("the other calls are these requests to the application's own tools", () => {
  const calls = stepsOf("ApiNode").filter(([id]) => !Object.hasOwn(MODEL_STEPS, id));
  assert.deepEqual(Object.fromEntries(calls.map(([id, step]) => [id, step.data])), TOOL_CALLS);
  for (const [id, step] of calls) {
    assert.equal(step.url, "{{CINATRA_BASE_URL}}/api/agents/passthrough", id);
    assert.equal(step.http_method, "POST", id);
    assert.ok(!Object.hasOwn(step, "toolbox_ids"), id);
  }
});

test("the start step asks for these inputs and declares the others as plumbing", () => {
  assert.equal(oas.start_node.$component_ref, "start");
  const { required, hidden } = refs.start.metadata.cinatra;
  assert.deepEqual(required, ["spec"]);
  assert.deepEqual([...hidden].sort(), ["agent_run_id", "packageSlug"]);
  assert.deepEqual([...required, ...hidden].sort(), refs.start.inputs.map((i) => i.title).sort());
  assert.deepEqual(oas.inputs.map((i) => i.title).sort(), refs.start.inputs.map((i) => i.title).sort());
});

test("the run ends on these values", () => {
  for (const outputs of [refs.end.outputs, oas.outputs]) {
    assert.deepEqual(titlesAndTypes(outputs), {
      requestId: "string",
      status: "string",
    });
  }
});

test("the steps run in this order and hand on these values", () => {
  assert.deepEqual(controlWires, [
    "author > propose",
    "propose > end",
    "start > author",
  ]);
  assert.deepEqual(dataWires, [
    "author.draft > propose.draft",
    "propose.requestId > end.requestId",
    "propose.status > end.status",
    "start.agent_run_id > author.agent_run_id",
    "start.agent_run_id > propose.agent_run_id",
    "start.packageSlug > author.packageSlug",
    "start.spec > author.spec",
  ]);
});

// Filing the draft is the one step that stops for the person: the application holds
// the run on its publish card in front of it, and the card's one row is the draft
// text that the step sends.
test("the draft is filed only from a publishing step whose card shows the text it sends", () => {
  const declaring = Object.entries(refs)
    .filter(([, step]) => Object.hasOwn(step.metadata?.cinatra ?? {}, "publishes"))
    .map(([id, step]) => [id, step.metadata.cinatra.publishes, step.metadata.cinatra.publishRows]);
  assert.deepEqual(declaring, [["propose", true, [{ label: "Proposal", input: "draft" }]]]);
  assert.equal(refs.propose.data.tool, "agent_creation_request_propose");
  assert.deepEqual(refs.propose.data.input, { draft: "{{ draft }}" });
});
