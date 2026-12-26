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

test("the run ends with a single message when the draft is not sent", () => {
  assert.equal(refs.draft_not_sent.message, "The draft was not sent.");
});

const probe = spawnSync("jq", ["--version"]);
const jqOptions = { skip: probe.error?.code === "ENOENT" && "jq is missing from PATH" };

function jq(program, input) {
  const result = spawnSync("jq", ["-r", program], { input: JSON.stringify(input), encoding: "utf8" });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.replace(/\n$/, "");
}

test("only explicit send answers pass, directly or inside one attachment envelope", jqOptions, () => {
  const program = refs.draft_decision_parse.output_values.verdict;
  const envelope = (text) => JSON.stringify({ text, attachments: [{ name: "file" }] });
  const send = JSON.stringify({ decision: "send" });
  const accepted = ["send", send, JSON.stringify({ decision: "send", approved: true })];
  const refused = [
    "do_not_send", "[Approved by operator]", "[Rejected by operator]", "", " ", " send ", "SEND",
    "unreadable", "{", send + " trailing", '"send"', "null", "true", "42", "[]", "{}", null,
    { decision: "send" }, ["send"], false, 1,
    JSON.stringify({ approved: true }),
    JSON.stringify({ decision: "do_not_send", approved: true }),
    JSON.stringify({ decision: "send", approved: false }),
    JSON.stringify({ decision: "send", approved: null }),
    JSON.stringify({ decision: "send", approved: "true" }),
    JSON.stringify({ decision: ["send"] }),
    JSON.stringify({ text: "send" }),
    JSON.stringify({ attachments: [send] }),
    JSON.stringify({ text: "send", attachments: [], extra: true }),
    JSON.stringify({ text: "do_not_send", attachments: [send] }),
  ];
  for (const answer of accepted) {
    assert.equal(jq(program, { answer }), "send", answer);
    assert.equal(jq(program, { answer: envelope(answer) }), "send", answer);
    assert.equal(jq(program, { answer: envelope(envelope(answer)) }), "stop", answer);
  }
  for (const answer of refused) {
    assert.equal(jq(program, { answer }), "stop", JSON.stringify(answer));
    assert.equal(jq(program, { answer: envelope(answer) }), "stop", JSON.stringify(answer));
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
