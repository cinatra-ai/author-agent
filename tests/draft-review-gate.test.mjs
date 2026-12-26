import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const flow = JSON.parse(readFileSync(new URL("../cinatra/oas.json", import.meta.url), "utf8"));
const refs = flow.$referenced_components;
const facts = {
  agentName: "Name",
  whatItDoes: "What it does",
  steps: "Steps",
  uses: "Agents and connectors it uses",
  outsideChanges: "What it may change outside",
};

test("the draft review shows five facts and requires one explicit choice", () => {
  const gate = refs.draft_gate;
  assert.equal(gate.name, "Review the draft");
  const meta = gate.metadata.cinatra;
  assert.equal(meta.riskClass, "read_only");
  assert.equal(meta.requiresApproval, true);
  assert.equal(meta.a2uiSurfaceId, "author-agent:draft-review:input");
  assert.equal(meta.autoSkipWhenInputsPresent, false);
  assert.equal(meta.surfaceGateInputs, true);
  const schema = meta.inputMessageSchema;
  assert.equal(schema.type, "object");
  assert.deepEqual(schema.required, ["decision"]);
  assert.deepEqual(Object.keys(schema.properties), [...Object.keys(facts), "decision"]);
  for (const [key, title] of Object.entries(facts)) {
    assert.deepEqual(schema.properties[key], { type: "string", title, readOnly: true });
  }
  assert.deepEqual(schema.properties.decision, {
    type: "string",
    title: "Decision",
    oneOf: [
      { const: "send", title: "Send to the administrator" },
      { const: "do_not_send", title: "Do not send" },
    ],
    "x-required": true,
  });
  assert.equal(Object.hasOwn(schema, "default"), false);
});

test("the run ends with a single message for each draft review outcome", () => {
  assert.equal(refs.draft_sent.message, "The draft was sent to the administrator.");
  assert.equal(refs.draft_not_sent.message, "The draft was not sent.");

  for (const [ending, source, branch] of [
    ["draft_sent", "propose", undefined],
    ["draft_not_sent", "draft_branch", "default"],
  ]) {
    const incoming = flow.control_flow_connections.filter((edge) => edge.to_node.$component_ref === ending);
    const outgoing = flow.control_flow_connections.filter((edge) => edge.from_node.$component_ref === ending);
    assert.deepEqual(incoming.map((edge) => [edge.from_node.$component_ref, edge.from_branch]), [[source, branch]]);
    assert.deepEqual(outgoing.map((edge) => edge.to_node.$component_ref), ["end"]);
  }
});

const probe = spawnSync("jq", ["--version"]);
const jqOptions = { skip: probe.error?.code === "ENOENT" && "jq is missing from PATH" };

function jq(program, input) {
  const result = spawnSync("jq", ["-r", program], { input: JSON.stringify(input), encoding: "utf8" });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.replace(/\n$/, "");
}

test("only the review form's exact send answer files the draft", () => {
  const inputs = flow.data_flow_connections.filter((edge) => edge.destination_node.$component_ref === "draft_decision");
  assert.deepEqual(inputs.map((edge) => [edge.source_node.$component_ref, edge.source_output, edge.destination_input]), [
    ["draft_gate", "userResponse", "answer"],
  ]);

  const match = refs.draft_decision.template.match(
    /^\{%- if answer == '([^']*)' -%\}([^{}]*)\{%- else -%\}([^{}]*)\{%- endif -%\}$/,
  );
  assert.ok(match, "draft_decision must compare the whole answer with one literal");
  const [, literal, yes, no] = match;
  function nextNode(answer) {
    const decision = answer === literal ? yes : no;
    const branch = refs.draft_branch.mapping[decision] ?? "default";
    const edge = flow.control_flow_connections.find(
      (edge) => edge.from_node.$component_ref === "draft_branch" && edge.from_branch === branch,
    );
    return edge.to_node.$component_ref;
  }

  const choices = refs.draft_gate.metadata.cinatra.inputMessageSchema.properties.decision.oneOf;
  const [send, doNotSend] = choices.map((choice) => JSON.stringify({ decision: choice.const }));
  assert.equal(nextNode(send), "propose");
  assert.equal(nextNode(doNotSend), "draft_not_sent");

  for (const answer of [
    "", " ", "send", "do_not_send", "[Approved by operator]", "[Resumed by operator after stop]",
    '{"decision":"do_not_send","decision":"send"}',
    '{"decision":"send","decision":"do_not_send"}',
    " " + send, send + " ", send + "\n",
    '{"decision": "send"}',
    '{"decision":"SEND"}',
    '{"decision":"send","approved":true}',
    "[" + send + "]",
    JSON.stringify({ text: send, attachments: [{ name: "file" }] }),
    "Please send the draft",
  ]) {
    assert.equal(nextNode(answer), "draft_not_sent", JSON.stringify(answer));
  }
});

const texts = refs.draft_texts.output_values;

test("each fact uses its own text or explicitly marks missing, blank and non-string values", jqOptions, () => {
  for (const key of Object.keys(facts)) {
    assert.equal(jq(texts[key], facts), facts[key]);
    for (const value of [undefined, "", " \t\n ", null, 42, false, {}, []]) {
      assert.equal(jq(texts[key], { ...facts, [key]: value }), "Not described.", key);
    }
  }
});

test("the display keeps all 50 step lines", jqOptions, () => {
  const steps = Array.from({ length: 50 }, (_, i) => `${i + 1}. Read a page`).join("\n");
  assert.equal(jq(texts.steps, { ...facts, steps }), steps);
});

test("the display counts UTF-16 units and leaves room for an ellipsis only when cut", jqOptions, () => {
  const display = (steps) => jq(texts.steps, { ...facts, steps });
  for (const full of ["a".repeat(2000), "😀".repeat(1000)]) {
    assert.equal(display(full), full);
    const cut = display(full + "x");
    assert.ok(cut.length <= 2000);
    assert.ok(cut.endsWith("…"));
    assert.equal(cut, Array.from(full).slice(0, -1).join("") + "…");
  }
});
