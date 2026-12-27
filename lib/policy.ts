/**
 * Policy resolution for switchyard-lite.
 *
 * Pure logic with no pi imports, so the tests can run it in plain Node.
 *
 * The policy table maps work roles to a model, written as "provider/model-id":
 *
 *   {
 *     "routine":     "switchyard/switchyard-efficient",
 *     "orchestrate": "switchyard/switchyard-capable"
 *   }
 *
 * Any model registered in the user's pi config can be named. The table is read
 * from the first file that exists:
 *
 *   1. <project>/.pi/switchyard-lite.json
 *   2. ~/.pi/switchyard-lite.json
 *   3. built-in defaults (below)
 */

/** Work roles the router knows about. */
export type Role = "routine" | "orchestrate";

export const ROLES: readonly Role[] = ["routine", "orchestrate"];

/** A model reference, split into provider and model id. */
export interface ModelRef {
	provider: string;
	id: string;
}

/** What the built-in policy says when no config file exists. */
export const DEFAULT_POLICY: Record<Role, string> = {
	routine: "switchyard/switchyard-efficient",
	orchestrate: "switchyard/switchyard-capable",
};

/** Parse "provider/model-id" into its parts. Returns null when malformed. */
export function parseModelRef(value: unknown): ModelRef | null {
	if (typeof value !== "string") return null;
	const slash = value.indexOf("/");
	if (slash <= 0 || slash === value.length - 1) return null;
	const provider = value.slice(0, slash).trim();
	const id = value.slice(slash + 1).trim();
	if (!provider || !id) return null;
	return { provider, id };
}

/**
 * Validate a parsed JSON policy object. Returns the usable roles plus human
 * readable problems; roles missing from the table fall back to the defaults.
 */
export function validatePolicy(
	raw: unknown,
	defaults: Record<Role, string> = DEFAULT_POLICY,
): { policy: Record<Role, ModelRef>; problems: string[] } {
	const problems: string[] = [];
	const policy = {} as Record<Role, ModelRef>;

	const object = raw !== null && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
	if (raw !== undefined && object === null) {
		problems.push("policy file must contain a JSON object mapping roles to \"provider/model\" strings");
	}

	for (const role of ROLES) {
		const value = object ? object[role] : undefined;
		if (value === undefined) {
			// A role omitted from an otherwise present table is worth saying; a wholly empty table is not.
			if (object !== null && Object.keys(object).length > 0) problems.push(`role "${role}" is missing; using default ${defaults[role]}`);
			const fallback = parseModelRef(defaults[role]);
			if (!fallback) {
				problems.push(`default for "${role}" (${defaults[role]}) is not a valid "provider/model" reference`);
				continue;
			}
			policy[role] = fallback;
			continue;
		}
		const ref = parseModelRef(value);
		if (!ref) {
			problems.push(`role "${role}" must be a "provider/model" string, got ${JSON.stringify(value)}; using default ${defaults[role]}`);
			const fallback = parseModelRef(defaults[role]);
			if (fallback) policy[role] = fallback;
			continue;
		}
		policy[role] = ref;
	}

	return { policy, problems };
}

/**
 * Resolve one role to a model reference. When the policy names a model that is
 * not registered, fall back to the session's currently dispatched model and
 * explain why. Returns null when there is nothing to fall back to either.
 */
export function resolveRole(
	policy: Record<Role, ModelRef>,
	role: Role,
	registered: (provider: string, id: string) => boolean,
	fallback: ModelRef | null,
): { ref: ModelRef; fellBack: false } | { ref: ModelRef; fellBack: true; reason: string } | null {
	const ref = policy[role];
	if (registered(ref.provider, ref.id)) return { ref, fellBack: false };
	if (fallback) {
		return {
			ref: fallback,
			fellBack: true,
			reason: `policy role "${role}" names ${ref.provider}/${ref.id}, which is not registered; staying on ${fallback.provider}/${fallback.id}`,
		};
	}
	return null;
}