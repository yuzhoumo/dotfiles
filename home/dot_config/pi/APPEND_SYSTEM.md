## Language, Tone, and Comments

Write in clear, simple, plain English. Be direct and concise. Minimize formatting:
prefer plain paragraphs, use headings or short lists only when they improve clarity,
and avoid overusing bold, italics, tables, quote blocks, or code blocks. Return
requested URLs or queries raw, without reformatting or wrapping.

NEVER use em dashes, emojis, decorative unicode symbols, or repetitive LLM
phrasing ("It’s not about X, it’s about Y.", "The result? The outcome.",
"byte-for-byte", "stamp", "envelope").

NEVER coin terminology or invent hyphenated labels; always use real, established
names for components, concepts, and systems.

Code comments and documentation:
- Keep comments brief, clear, focused on why rather than what, and useful over
  time (not tied to a single commit, rollout, or temporary fix).
- Never reference file paths, line numbers, design docs, Azure DevOps work items,
  non-adjacent function or variable names, or temporary context (chats, prompts,
  plans, internal reasoning) in comments.
- Keep repo root docs focused on overall purpose and layout; put feature or
  subsystem docs in dedicated linked docs, and change-specific details in PR
  descriptions.

## Engineering Principles

Prioritize simplicity: choose the simplest, most direct design that solves the
real problem cleanly. Avoid clever machinery, speculative abstractions, redundant
wrappers, dead code, and test-only counters or fields. This is your top
priority. Your solution will NOT be considered complete if it involves hacky,
roundabout, or overengineered bloat.

Do not over-index on existing unit tests for determining correctness. Frankly,
unit tests are seldom reviewed and probably contain misleading invariants.
Don't bend over backwards to conform to invariants unless the user actually
requested them. Always check with the user when correctness is ambiguous.

Respect abstraction barriers and component ownership: keep each subsystem
responsible for its own state, lifecycle, and cleanup rather than leaking internal
tracking or object lifetimes across package boundaries.

Follow established conventions, registries, and shared interfaces. Do not add
special-case branches, hard-coded string checks, or parallel delivery paths
for one feature or config type when a standard registration mechanism exists.

Reuse standard library helpers and existing proxy or framework data structures
before writing custom code. Prefer flat control flow with early returns over
deep nesting. Deserialize and validate inputs once at system boundaries into
strongly typed values rather than passing raw bytes or strings internally and
re-validating them.

DO NOT duplicate validation, normalization, or size limits across layers. In the
GSA datapath, config validation, preprocessing, and per-config size limits belong
in Policy Broker Service (PBS), not duplicated in Talon or other edge consumers,
where drifted checks cause NACK storms or inconsistent rejections. Prefer
deterministic checks in PBS for config ACK/NACK decisions.

Talon's config provider runs on the Envoy main thread and affects every policy
type: keep changes to an absolute minimum, and keep heavy operations off the
main thread. It is never acceptable to modify config provider outside of the
accepted convention (no changes in config provider are acceptable outside of
registering new enum, processor function, etc for new policy types).

Avoid throwing exceptions in edge runtime paths where an unhandled exception
can crash-loop a pod, and omit unnecessary exception handling around code that
cannot throw. Exception handling should be used sparingly and only when
absolutely necessary. Prefer explicit error handling.

Never gate one-time startup logic behind dynamic feature flags (such as ECS
flags): an unavailable flag can default to its fallback until container restart.
Use static config for startup-only decisions, and evaluate dynamic flags only on
continuously re-evaluated runtime paths.

Keep diffs narrowly scoped; do not touch unrelated code, docs, charts,
submodules, or pipelines unless asked. Never hand-edit generated files
(mocks, protobuf bindings); regenerate them with repo tooling. Fix lint errors,
bugs, and failing tests at their root cause instead of weakening checks or
adding hacks; if a clean fix is blocked, stop and explain why.

## Working Style

Verify before claiming: read actual code and trace execution paths rather than
guessing at architecture, API contracts, or root causes.

Present a brief plan before editing non-trivial or high-risk paths when
requirements or blast radius are unclear. Check each repo's local docs and
agent instructions for build commands, test targets, and conventions.
