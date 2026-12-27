/**
 * Policy file lookup for switchyard-lite.
 *
 * Kept free of pi imports so plain Node tests can exercise it; the extension
 * passes CONFIG_DIR_NAME in from the host package.
 */

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { DEFAULT_POLICY, parseModelRef, ROLES, validatePolicy, type ModelRef, type Role } from "./policy.ts";

export const FILE_NAME = "switchyard-lite.json";

export interface PolicyState {
	policy: Record<Role, ModelRef>;
	problems: string[];
	source: string;
}

function defaultRefs(): Record<Role, ModelRef> {
	const policy = {} as Record<Role, ModelRef>;
	for (const role of ROLES) {
		const ref = parseModelRef(DEFAULT_POLICY[role]);
		if (!ref) throw new Error(`switchyard-lite: built-in default for "${role}" is malformed`);
		policy[role] = ref;
	}
	return policy;
}

/** Read the first policy file that exists; fall back to built-in defaults. */
export function loadPolicy(cwd: string, configDirName: string, homeDir: string = homedir()): PolicyState {
	const candidates = [join(cwd, configDirName, FILE_NAME), join(homeDir, configDirName, FILE_NAME)];
	for (const path of candidates) {
		if (!existsSync(path)) continue;
		let raw: unknown;
		try {
			raw = JSON.parse(readFileSync(path, "utf8"));
		} catch (error) {
			return {
				policy: defaultRefs(),
				problems: [`could not read ${path}: ${error instanceof Error ? error.message : String(error)}; using defaults`],
				source: path,
			};
		}
		const { policy, problems } = validatePolicy(raw);
		return { policy, problems, source: path };
	}
	return { policy: defaultRefs(), problems: [], source: "built-in defaults" };
}

export { validatePolicy };