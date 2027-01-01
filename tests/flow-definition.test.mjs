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
    "draft_texts_wrap": "PluginTemplateNode",
    "draft_texts": "PluginExtractNode",
    "draft_gate": "InputMessageNode",
    "draft_answer_wrap": "PluginTemplateNode",
    "draft_decision": "PluginExtractNode",
    "draft_branch": "BranchingNode",
    "draft_not_sent": "OutputMessageNode",
    "draft_sent": "OutputMessageNode",
    "end": "EndNode",
    "propose": "ApiNode"
  });
  assert.deepEqual(oas.nodes.map((node) => node.$component_ref).sort(), Object.keys(types).sort());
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

const fields = ["agentName", "whatItDoes", "steps", "uses", "outsideChanges"];
const text = (title) => ({ title, type: "string" });
const optional = (title) => ({ ...text(title), default: "" });

test("the review receives only the five descriptions and returns one answer", () => {
  const [draft, ...facts] = refs.author.outputs;
  assert.equal(draft.title, "draft");
  assert.equal(draft.type, "string");
  assert.equal(Object.hasOwn(draft, "default"), false);
  for (const ports of [facts, refs.draft_texts_wrap.inputs, refs.draft_texts.outputs, refs.draft_gate.inputs]) {
    assert.deepEqual(ports, fields.map(optional));
  }
  assert.deepEqual(refs.draft_texts.inputs, [text("text")]);
  assert.deepEqual(refs.draft_gate.outputs, [text("userResponse")]);
  assert.deepEqual(refs.draft_answer_wrap.inputs, [optional("answer")]);
  assert.deepEqual(refs.draft_answer_wrap.outputs, [text("output")]);
  assert.deepEqual(refs.draft_decision.inputs, [text("text")]);
  assert.deepEqual(refs.draft_decision.outputs, [{ ...text("decision"), default: "stop" }]);
  assert.deepEqual(refs.draft_branch.inputs, [text("decision")]);
  assert.deepEqual(refs.draft_not_sent.inputs, []);
});

test("without a proposal the request ID and status default to empty strings", () => {
  for (const outputs of [refs.end.outputs, oas.outputs]) {
    assert.deepEqual(outputs, [optional("requestId"), optional("status")]);
  }
});

test("the steps run in this order and hand on these values", () => {
  assert.deepEqual(controlWires, [
    "author > draft_texts_wrap",
    "draft_texts_wrap > draft_texts",
    "draft_texts > draft_gate",
    "draft_gate > draft_answer_wrap",
    "draft_answer_wrap > draft_decision",
    "draft_decision > draft_branch",
    "draft_branch.send > propose",
    "draft_branch.default > draft_not_sent",
    "draft_not_sent > end",
    "propose > draft_sent",
    "draft_sent > end",
    "start > author",
  ].sort());
  assert.deepEqual(dataWires, [
    ...fields.map((key) => `author.${key} > draft_texts_wrap.${key}`),
    "draft_texts_wrap.output > draft_texts.text",
    ...fields.map((key) => `draft_texts.${key} > draft_gate.${key}`),
    "draft_gate.userResponse > draft_answer_wrap.answer",
    "draft_answer_wrap.output > draft_decision.text",
    "draft_decision.decision > draft_branch.decision",
    "author.draft > propose.draft",
    "propose.requestId > end.requestId",
    "propose.status > end.status",
    "start.agent_run_id > author.agent_run_id",
    "start.agent_run_id > propose.agent_run_id",
    "start.packageSlug > author.packageSlug",
    "start.spec > author.spec",
  ].sort());
});

test("only the gate's send branch files the original draft and no step declares publishing", () => {
  for (const [id, step] of Object.entries(refs)) {
    for (const key of ["publishes", "publishRows"]) {
      assert.equal(Object.hasOwn(step.metadata?.cinatra ?? {}, key), false, id);
    }
  }
  // Follow the only incoming control edge at each step back to the gate.
  for (const [target, source] of [
    ["propose", "draft_branch.send"],
    ["draft_branch", "draft_decision"],
    ["draft_decision", "draft_answer_wrap"],
    ["draft_answer_wrap", "draft_gate"],
  ]) {
    assert.deepEqual(controlWires.filter((wire) => wire.endsWith(" > " + target)), [source + " > " + target]);
  }
  assert.deepEqual(refs.draft_branch.mapping, { send: "send" });
  assert.deepEqual(refs.draft_branch.branches, ["default", "send"]);
  assert.equal(refs.draft_answer_wrap.template, "{\"answer\": {{ answer | tojson | replace('`', '\\\\u0060') }} }");
  assert.deepEqual(dataWires.filter((wire) => wire.endsWith(" > propose.draft")), ["author.draft > propose.draft"]);
  assert.equal(refs.propose.data.tool, "agent_creation_request_propose");
  assert.deepEqual(refs.propose.data.input, { draft: "{{ draft }}" });
});

test("the filing step waits for exactly the one choice of the review step that leads to it", () => {
  assert.deepEqual(refs.propose.metadata.cinatra.filesAfterAnswer, { decision: "send" });
  const choices = refs.draft_gate.metadata.cinatra.inputMessageSchema.properties.decision.oneOf.map((choice) => choice.const);
  const leading = choices.filter((choice) =>
    controlWires.includes(`draft_branch.${refs.draft_branch.mapping[choice] ?? "default"} > propose`));
  assert.deepEqual(leading, [refs.propose.metadata.cinatra.filesAfterAnswer.decision]);
});
