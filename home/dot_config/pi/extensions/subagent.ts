import { isAbsolute, resolve } from "node:path";
import {
	createAgentSession,
	createCodemodeExtension,
	createMcpExtension,
	createToolSearchExtension,
	createReadOnlyTools,
	DefaultResourceLoader,
	type ExtensionAPI,
	type ExtensionContext,
	getAgentDir,
	type SessionEntry,
	SessionManager,
	type SessionStats,
	SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { type Static, Type } from "typebox";

const defaultModel = process.env.PI_SUBAGENT_MODEL ?? "github-copilot/gpt-6.1-terra";
const assignment = Type.String({ minLength: 1 });
const taskSchema = Type.Object({
	task: assignment,
	model: Type.Optional(Type.String({ description: `Model ID or provider/id. Default: ${defaultModel}.` })),
	thinking: Type.Optional(Type.Enum(["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const)),
	tools: Type.Optional(Type.Array(Type.String({ pattern: "^[^+-]" }), {
		description: "Pi tool names. Default: read, grep, find, ls. Include codemode for MCP.",
	})),
	cwd: Type.Optional(Type.String()),
	instructions: Type.Optional(Type.String()),
	maxTurns: Type.Optional(Type.Integer({ minimum: 0, description: "Default 12; 0 unlimited." })),
	maxChars: Type.Optional(Type.Integer({ minimum: 0, description: "Result length. Default 4000; 0 unlimited." })),
});

interface Finding {
	text: string;
	failed: boolean;
	tokens?: SessionStats["tokens"];
	cost?: number;
}

function recordUsage(pi: ExtensionAPI, entries: SessionEntry[]) {
	for (const entry of entries) {
		if (entry.type === "usage") {
			pi.appendUsage({ kind: "subagent", provider: entry.provider, model: entry.model, usage: entry.usage });
		} else if (entry.type === "message" && entry.message.role === "assistant") {
			const { provider, model, responseModel, usage } = entry.message;
			pi.appendUsage({ kind: "subagent", provider, model: responseModel ?? model, usage });
		} else if (entry.type === "message" && entry.message.role === "toolResult" && entry.message.usage) {
			pi.appendUsage({ kind: "subagent", provider: "Tools", model: "summaries", usage: entry.message.usage });
		} else if ((entry.type === "compaction" || entry.type === "branch_summary") && entry.usage) {
			pi.appendUsage({ kind: "subagent", provider: "Tools", model: "summaries", usage: entry.usage });
		}
	}
}

async function runWorker(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	task: Static<typeof taskSchema>,
	signal: AbortSignal,
): Promise<Finding> {
	const cwd = resolve(ctx.cwd, task.cwd ?? ".");
	const modelId = task.model ?? defaultModel;
	const provider = ctx.model?.provider ?? "github-copilot";
	const model = ctx.modelRegistry.getAll().find((m) =>
		modelId.includes("/") ? `${m.provider}/${m.id}` === modelId : m.provider === provider && m.id === modelId,
	);
	if (!model) throw new Error(`Unknown subagent model: ${modelId}`);

	const { maxTurns = 12, maxChars = 4000 } = task;
	const tools = task.tools ?? createReadOnlyTools(cwd).map((tool) => tool.name);
	const extensionFactories = [];
	if (tools.includes("codemode")) extensionFactories.push(createCodemodeExtension({ mode: "on" }));
	if (tools.includes("tool_search")) extensionFactories.push(createToolSearchExtension());
	if (extensionFactories.length || tools.some((name) => name.startsWith("mcp__"))) {
		extensionFactories.push(createMcpExtension());
	}
	const paths = pi.getAllTools()
		.filter(({ name }) => tools.includes(name) && name !== "subagent" && name !== "wait_agent")
		.map(({ sourceInfo }) => sourceInfo.path)
		.filter(isAbsolute);

	const settingsManager = SettingsManager.inMemory(
		{ cacheWarming: "off", retry: { enabled: false }, compaction: { enabled: false } },
		{ projectTrusted: cwd === ctx.cwd && ctx.isProjectTrusted() },
	);
	const resourceLoader = new DefaultResourceLoader({
		cwd,
		agentDir: getAgentDir(),
		settingsManager,
		noExtensions: true,
		extensionFactories,
		additionalExtensionPaths: [...new Set(paths)],
		noPromptTemplates: true,
		noThemes: true,
		appendSystemPromptOverride: (base) => [
			...base,
			"Complete the assigned task. Return concise results with evidence, not a work log.",
			...(maxTurns ? [`Finish within ${maxTurns} turns.`] : []),
			...(task.instructions ? [task.instructions] : []),
		],
	});
	await resourceLoader.reload();
	signal.throwIfAborted();
	const { session } = await createAgentSession({
		cwd,
		model,
		thinkingLevel: task.thinking ?? "low",
		settingsManager,
		resourceLoader,
		sessionManager: SessionManager.inMemory(cwd),
		tools,
	});
	const abort = () => void session.abort();
	signal.addEventListener("abort", abort, { once: true });
	try {
		signal.throwIfAborted();
		await session.bindExtensions({});
		signal.throwIfAborted();
		let turns = 0;
		const finishTurn = session.agent.finishTurn;
		session.agent.finishTurn = async (turn, turnSignal) => {
			const decision = await finishTurn?.(turn, turnSignal);
			if ((maxTurns && ++turns >= maxTurns) || signal.aborted) return { action: "end" };
			return decision || undefined;
		};
		await session.prompt(task.task, { expandPromptTemplates: false });
		const { tokens, cost } = session.getSessionStats();
		const last = session.messages.at(-1);
		const ok = last?.role === "assistant" && last.stopReason === "stop";
		const text = ok ? session.getLastAssistantText() : last?.role === "assistant" ? last.errorMessage : undefined;
		return {
			text: maxChars && text && text.length > maxChars
				? text.slice(0, maxChars) + " [truncated]"
				: text || (maxTurns && turns >= maxTurns ? "Turn limit reached." : "No final answer."),
			failed: !ok || !text,
			tokens,
			cost,
		};
	} finally {
		signal.removeEventListener("abort", abort);
		try {
			await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
			// Account for completed turns even if the worker failed or was cancelled.
			recordUsage(pi, session.sessionManager.getEntries());
		} finally {
			session.dispose();
		}
	}
}

interface Job {
	model: string;
	controller: AbortController;
	result: Promise<Finding>;
	claimed?: boolean;
	ready?: Finding;
}

function formatFinding(id: number, finding: Finding) {
	return `Agent ${id}${finding.failed ? " failed" : ""}: ${finding.text}`;
}

export default function (pi: ExtensionAPI) {
	const jobs = new Map<number, Job>();
	let nextId = 1;

	function resume(ctx: ExtensionContext) {
		if (!ctx.isIdle()) return;
		const results = [];
		for (const [id, { ready, claimed }] of jobs) {
			if (!ready || claimed) continue;
			results.push(formatFinding(id, ready));
			jobs.delete(id);
		}
		if (!results.length) return;
		pi.sendMessage({
			customType: "subagent-results",
			content: ["Background results collected. Continue the delegated task using these findings:", ...results].join("\n\n"),
			display: true,
		}, { triggerTurn: true });
	}

	async function cancelAll() {
		const pending = [...jobs.values()];
		jobs.clear();
		for (const job of pending) job.controller.abort();
		await Promise.all(pending.map((job) => job.result));
	}
	pi.on("session_shutdown", cancelAll);
	// Workers append usage during shutdown, before navigation changes the active leaf.
	pi.on("session_before_tree", cancelAll);
	pi.on("agent_settled", (event, ctx) => {
		if (event.aborted) return cancelAll();
		resume(ctx);
	});

	async function collect(ids: number[], signal?: AbortSignal) {
		if (!ids.length) throw new Error("No outstanding subagents.");
		const selected = ids.map((id) => {
			const job = jobs.get(id);
			if (!job || job.claimed) throw new Error(`No outstanding subagent ${id}.`);
			job.claimed = true;
			return { id, ...job };
		});
		const cancel = () => selected.forEach((job) => job.controller.abort());
		signal?.addEventListener("abort", cancel, { once: true });
		try {
			if (signal?.aborted) cancel();
			const results = await Promise.all(selected.map(async ({ id, model, result }) => ({ id, model, ...await result })));
			return {
				content: results.map((result) => ({
					type: "text" as const,
					text: formatFinding(result.id, result),
				})),
				details: { usage: results.map(({ text, ...stats }) => stats) },
			};
		} finally {
			signal?.removeEventListener("abort", cancel);
			for (const id of ids) jobs.delete(id);
		}
	}

	pi.registerTool({
		name: "subagent",
		label: "Subagent",
		description: "Delegate self-contained tasks in parallel with fresh context. Strings use cheap read-only defaults; objects override per worker. Background batches automatically deliver results when idle. Use wait_agent to collect earlier.",
		parameters: Type.Object({
			tasks: Type.Array(Type.Union([assignment, taskSchema]), { minItems: 1 }),
			background: Type.Optional(Type.Boolean()),
		}),
		async execute(_call, { tasks, background }, signal, _update, ctx) {
			signal?.throwIfAborted();
			const ids = tasks.map((entry) => {
				const task = typeof entry === "string" ? { task: entry } : entry;
				const id = nextId++;
				const controller = new AbortController();
				const result = runWorker(pi, ctx, task, controller.signal).catch((error) => ({
					failed: true,
					text: String(error),
				}));
				jobs.set(id, { model: task.model ?? defaultModel, controller, result });
				return id;
			});
			if (!background) return collect(ids, signal);
			const batch = ids.map(async (id) => {
				const finding = await jobs.get(id)!.result;
				const job = jobs.get(id);
				if (job && !job.claimed && ctx.hasUI) {
					ctx.ui.notify(`Agent ${id} ${finding.failed ? "failed" : "finished"}`, finding.failed ? "warning" : "info");
				}
				return { id, finding };
			});
			void Promise.all(batch).then((results) => {
				// Explicit waits and cancellation may have removed jobs while the batch ran.
				for (const { id, finding } of results) {
					const job = jobs.get(id);
					if (job) job.ready = finding;
				}
				if (jobs.size) resume(ctx);
			});
			return { content: [{ type: "text", text: `Started agents: ${ids.join(", ")}` }], details: { ids } };
		},
	});
	pi.registerTool({
		name: "wait_agent",
		label: "Wait for subagents",
		executionMode: "sequential",
		description: "Wait for one background agent by ID, or omit id to collect all outstanding results. No polling.",
		parameters: Type.Object({ id: Type.Optional(Type.Integer()) }),
		async execute(_call, { id }, signal) {
			const ids = id === undefined ? [...jobs].filter(([, job]) => !job.claimed).map(([id]) => id) : [id];
			return collect(ids, signal);
		},
	});
}
