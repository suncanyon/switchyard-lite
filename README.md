# switchyard-lite

A minimal local model router for [pi](https://pi.dev). It answers one question per
request — which model should serve this turn — using a small policy table you can edit.

Instead of running a network proxy, it registers two models that show up in `/model`:

| You select | What it is for | Default target |
|---|---|---|
| `switchyard-lite/routine` | Routine work and tool-call follow-ups | `switchyard/switchyard-efficient` |
| `switchyard-lite/orchestrate` | Task orchestration, planning, hard problems | `switchyard/switchyard-capable` |

Each one dispatches to whichever model the policy table names for that role. Within a
turn, follow-up requests (after tool results or retries) stay on the model that already
answered, so prompt caches survive; a new user message re-routes.

## Install

The package is private, so install it from the git repository:

```bash
pi install git:github.com/suncanyon/switchyard-lite
```

Then pick a model in `/model`, or start pi with one:

```bash
pi --model switchyard-lite/routine
```

## The policy table

The table maps each role to a model, written as `provider/model-id`. Pi reads the first
file that exists:

1. `<project>/.pi/switchyard-lite.json` (per project)
2. `~/.pi/switchyard-lite.json` (global)
3. Built-in defaults (the table above)

Example:

```json
{
  "routine": "switchyard/switchyard-efficient",
  "orchestrate": "switchyard/switchyard-capable"
}
```

The table can name **any** model registered in your pi config — not just the switchyard
ones. For example, once a faster small model is registered, point `routine` at it:

```json
{
  "routine": "switchyard/switchyard-fast",
  "orchestrate": "switchyard/switchyard-capable"
}
```

A role you leave out of the table keeps its default. Run `/switchyard-policy` in a pi
session to see which file is in effect, what each role resolves to, and whether the
named models are actually registered.

## When a named model is not registered

If the table names a model that pi does not know about, the session stays on the model
that last answered and pi shows a warning saying which role named the missing model.
On the very first request of a session, where there is nothing to fall back to, the
request fails with an error telling you to fix the table. Nothing is silently rerouted.

## Development

Tests run in plain Node with no dependencies:

```bash
node --test test/
```

Layout:

| Path | Role |
|---|---|
| `extensions/switchyard-lite.ts` | The pi extension: registers the two virtual models and the `/switchyard-policy` command |
| `lib/policy.ts` | Pure policy logic: table validation, model-reference parsing, role resolution with fallback |
| `lib/config.ts` | Reads the first policy file that exists; defaults when none does |
| `test/policy.test.ts` | Covers parsing, defaults, overrides, and every fallback path |

## What this is not

This is not the full Switchyard (the Rust routing proxy). It has no HTTP surface, no
wire-format translation, and no per-request classifier. It is a policy table plus two
selectable models, which covers routing routine work to a small model and orchestration
to a capable one.