/**
 * switchyard-lite: a minimal local model router for pi.
 *
 * Registers two virtual models that appear in /model:
 *
 *   switchyard-lite/routine      routine work and tool calls
 *   switchyard-lite/orchestrate  task orchestration and planning
 *
 * Each one reads the policy table and dispatches to whichever registered
 * model the table names for that role. The table is user-editable:
 *
 *   1. <project>/.pi/switchyard-lite.json
 *   2. ~/.pi/switchyard-lite.json
 *   3. built-in defaults: routine -> switchyard/switchyard-efficient,
 *      orchestrate -> switchyard/switchyard-capable
 *
 * The table can name ANY model registered in pi, not just the switchyard
 * ones. When it names a model that is not registered, the session stays on
 * the model that last answered and pi is told why.
 *
 * Usage: pi --model switchyard-lite/routine   (or pick it in /model)
 */

import { CONFIG_DIR_NAME, type ExtensionAPI, type ExtensionContext, type ModelRoute, type ModelRouteRequest } from "@earendil-works/pi-coding-agent";

import { loadPolicy } from "../lib/config.ts";
import { resolveRole, type ModelRef, type Role } from "../lib/policy.ts";

const PROVIDER = "switchyard-lite";
const FILE_NAME = "switchyard-lite.json";

/** Sticky model: tool follow-ups and retries stay on the model that handled the turn. */
function stickyRef(request: ModelRouteRequest, ctx: ExtensionContext): ModelRef | null {
	const sticky = request.failed ?? request.previous;
	if (!sticky) return null;
	// Do not stick to a virtual model of our own; routing already resolved it to a physical one.
	return { provider: sticky.model.provider, id: sticky.model.id };
}

function makeRouter(role: Role) {
	return function route(request: ModelRouteRequest, ctx: ExtensionContext): ModelRoute {
		const state = loadPolicy(ctx.cwd, CONFIG_DIR_NAME);
		for (const problem of state.problems) ctx.ui.notify(`switchyard-lite: ${problem}`, "warning");

		// Compaction summaries and other out-of-loop requests go to the routine role.
		const effectiveRole: Role = request.reason === "direct" ? "routine" : role;
		// Tool follow-ups and retries stay on the model that handled the turn, so prompt caches survive.
		const sticky = request.reason === "user" || request.reason === "direct" ? null : stickyRef(request, ctx);

		const resolved = resolveRole(
			state.policy,
			effectiveRole,
			(provider, id) => ctx.modelRegistry.find(provider, id) !== undefined,
			sticky,
		);
		if (!resolved) {
			throw new Error(
				`switchyard-lite: policy role "${effectiveRole}" names ${state.policy[effectiveRole].provider}/${state.policy[effectiveRole].id}, ` +
					"which is not registered, and no earlier model to fall back to. Fix " +
					`${CONFIG_DIR_NAME}/${FILE_NAME} or pick a different model.`,
			);
		}
		if (resolved.fellBack) ctx.ui.notify(`switchyard-lite: ${resolved.reason}`, "warning");

		const model = ctx.modelRegistry.find(resolved.ref.provider, resolved.ref.id);
		if (!model) throw new Error(`switchyard-lite: ${resolved.ref.provider}/${resolved.ref.id} disappeared from the catalog`);
		return { model, thinkingLevel: request.thinkingLevel };
	};
}

export default function (pi: ExtensionAPI) {
	pi.registerVirtualModel({
		provider: PROVIDER,
		id: "routine",
		name: "Routine (switchyard-lite)",
		route: makeRouter("routine"),
	});
	pi.registerVirtualModel({
		provider: PROVIDER,
		id: "orchestrate",
		name: "Orchestrate (switchyard-lite)",
		route: makeRouter("orchestrate"),
	});

	pi.registerCommand("switchyard-policy", {
		description: "Show the switchyard-lite routing policy in effect",
		handler: async (_args, ctx) => {
			const state = loadPolicy(ctx.cwd, CONFIG_DIR_NAME);
			const lines = [`Source: ${state.source}`];
			for (const role of ["routine", "orchestrate"] as const) {
				const ref = state.policy[role];
				const registered = ctx.modelRegistry.find(ref.provider, ref.id) !== undefined;
				lines.push(`${role}: ${ref.provider}/${ref.id}${registered ? "" : "  (NOT REGISTERED)"}`);
			}
			for (const problem of state.problems) lines.push(`warning: ${problem}`);
			ctx.ui.notify(lines.join("\n"), "info");
		},
	});
}