import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseModelRef, validatePolicy, resolveRole, DEFAULT_POLICY, ROLES } from "../lib/policy.ts";
import { loadPolicy } from "../lib/config.ts";

test("parseModelRef splits provider and id", () => {
	assert.deepEqual(parseModelRef("switchyard/switchyard-efficient"), { provider: "switchyard", id: "switchyard-efficient" });
	assert.deepEqual(parseModelRef("openai-codex/gpt-5.6-sol"), { provider: "openai-codex", id: "gpt-5.6-sol" });
});

test("parseModelRef rejects malformed references", () => {
	assert.equal(parseModelRef(""), null);
	assert.equal(parseModelRef("no-slash"), null);
	assert.equal(parseModelRef("/leading"), null);
	assert.equal(parseModelRef("trailing/"), null);
	assert.equal(parseModelRef(42), null);
	assert.equal(parseModelRef(null), null);
});

test("parseModelRef accepts an id containing a slash after the first", () => {
	// "provider/a/b" splits on the FIRST slash: provider "provider", id "a/b".
	assert.deepEqual(parseModelRef("provider/a/b"), { provider: "provider", id: "a/b" });
});

test("default policy routes routine to efficient and orchestrate to capable", () => {
	assert.equal(DEFAULT_POLICY.routine, "switchyard/switchyard-efficient");
	assert.equal(DEFAULT_POLICY.orchestrate, "switchyard/switchyard-capable");
	const { policy, problems } = validatePolicy({});
	assert.deepEqual(problems, []);
	assert.deepEqual(policy.routine, { provider: "switchyard", id: "switchyard-efficient" });
	assert.deepEqual(policy.orchestrate, { provider: "switchyard", id: "switchyard-capable" });
});

test("a full policy table overrides both roles with any registered model", () => {
	const { policy, problems } = validatePolicy({
		routine: "switchyard/switchyard-fast",
		orchestrate: "anthropic/claude-sonnet-4-5",
	});
	assert.deepEqual(problems, []);
	assert.deepEqual(policy.routine, { provider: "switchyard", id: "switchyard-fast" });
	assert.deepEqual(policy.orchestrate, { provider: "anthropic", id: "claude-sonnet-4-5" });
});

test("a partial or malformed table falls back to defaults per role and reports problems", () => {
	const { policy, problems } = validatePolicy({ routine: "not-a-ref", orchestrate: "anthropic/claude-sonnet-4-5" });
	assert.equal(problems.length, 1);
	assert.match(problems[0], /routine/);
	assert.deepEqual(policy.routine, { provider: "switchyard", id: "switchyard-efficient" });
	assert.deepEqual(policy.orchestrate, { provider: "anthropic", id: "claude-sonnet-4-5" });

	const missing = validatePolicy({ routine: "anthropic/claude-sonnet-4-5" });
	assert.equal(missing.problems.length, 1);
	assert.match(missing.problems[0], /orchestrate/);

	const notAnObject = validatePolicy([1, 2]);
	assert.ok(notAnObject.problems.length >= 1);
});

test("resolveRole returns the policy model when registered", () => {
	const registered = (provider: string, id: string) => provider === "switchyard" && id === "switchyard-efficient";
	const result = resolveRole(
		{ routine: { provider: "switchyard", id: "switchyard-efficient" }, orchestrate: { provider: "switchyard", id: "switchyard-capable" } },
		"routine",
		registered,
		{ provider: "other", id: "model" },
	);
	assert.ok(result && !result.fellBack);
	assert.deepEqual(result!.ref, { provider: "switchyard", id: "switchyard-efficient" });
});

test("resolveRole falls back to the session model with a reason when the policy names an unregistered model", () => {
	const registered = (provider: string, id: string) => provider === "other" && id === "model";
	const fallback = { provider: "other", id: "model" };
	const result = resolveRole(
		{ routine: { provider: "switchyard", id: "switchyard-fast" }, orchestrate: fallback },
		"routine",
		registered,
		fallback,
	);
	assert.ok(result && result.fellBack);
	assert.deepEqual(result!.ref, fallback);
	assert.match(result!.reason, /switchyard-fast/);
	assert.match(result!.reason, /not registered/);
});

test("resolveRole returns null when the model is unregistered and there is nothing to fall back to", () => {
	const result = resolveRole(
		{ routine: { provider: "switchyard", id: "switchyard-fast" }, orchestrate: { provider: "switchyard", id: "switchyard-capable" } },
		"routine",
		() => false,
		null,
	);
	assert.equal(result, null);
});

test("loadPolicy uses built-in defaults when no file exists", () => {
	const dir = mkdtempSync(join(tmpdir(), "swl-"));
	try {
		const state = loadPolicy(join(dir, "project"), ".pi", join(dir, "home"));
		assert.equal(state.source, "built-in defaults");
		assert.deepEqual(state.problems, []);
		assert.deepEqual(state.policy.routine, { provider: "switchyard", id: "switchyard-efficient" });
		for (const role of ROLES) assert.ok(state.policy[role]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("loadPolicy prefers the project file over the home file", () => {
	const dir = mkdtempSync(join(tmpdir(), "swl-"));
	try {
		mkdirSync(join(dir, "project", ".pi"), { recursive: true });
		mkdirSync(join(dir, "home", ".pi"), { recursive: true });
		writeFileSync(join(dir, "project", ".pi", "switchyard-lite.json"), JSON.stringify({ routine: "anthropic/claude-haiku-4-5" }));
		writeFileSync(join(dir, "home", ".pi", "switchyard-lite.json"), JSON.stringify({ routine: "openai/gpt-5.6" }));
		const state = loadPolicy(join(dir, "project"), ".pi", join(dir, "home"));
		assert.equal(state.source, join(dir, "project", ".pi", "switchyard-lite.json"));
		assert.deepEqual(state.policy.routine, { provider: "anthropic", id: "claude-haiku-4-5" });
		// orchestrate was missing from the project file, so it uses the default.
		assert.deepEqual(state.policy.orchestrate, { provider: "switchyard", id: "switchyard-capable" });
		assert.equal(state.problems.length, 1);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("loadPolicy reports broken JSON and still returns a usable policy", () => {
	const dir = mkdtempSync(join(tmpdir(), "swl-"));
	try {
		mkdirSync(join(dir, "project", ".pi"), { recursive: true });
		writeFileSync(join(dir, "project", ".pi", "switchyard-lite.json"), "{ not json");
		const state = loadPolicy(join(dir, "project"), ".pi", join(dir, "home"));
		assert.equal(state.problems.length, 1);
		assert.match(state.problems[0], /could not read/);
		assert.deepEqual(state.policy.routine, { provider: "switchyard", id: "switchyard-efficient" });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});