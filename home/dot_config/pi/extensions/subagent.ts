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
	tools: Type.Optional(Type.Array(Type.String(), {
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
		} finally {
			session.dispose();
		}
	}
}

export default function (pi: ExtensionAPI) {
	const jobs = new Map<number, { model: string; controller: AbortController; result: Promise<Finding> }>();
	let nextId = 1;

	async function cancelAll() {
		const pending = [...jobs.values()];
		jobs.clear();
		for (const job of pending) job.controller.abort();
		await Promise.all(pending.map((job) => job.result));
	}
	pi.on("session_shutdown", cancelAll);
	pi.on("agent_settled", (event) => {
		if (event.aborted) return cancelAll();
	});

	async function collect(ids: number[], signal?: AbortSignal) {
		if (!ids.length) throw new Error("No outstanding subagents.");
		const selected = ids.map((id) => {
			const job = jobs.get(id);
			if (!job) throw new Error(`No outstanding subagent ${id}.`);
			return { id, ...job };
		});
		const cancel = () => selected.forEach((job) => job.controller.abort());
		signal?.addEventListener("abort", cancel, { once: true });
		try {
			if (signal?.aborted) cancel();
			const results = await Promise.all(selected.map(async ({ id, model, result }) => ({ id, model, ...await result })));
			return {
				content: results.map(({ id, failed, text }) => ({
					type: "text" as const,
					text: `Agent ${id}${failed ? " failed" : ""}: ${text}`,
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
		description: "Delegate self-contained tasks in parallel with fresh context. Strings use cheap read-only defaults; objects override per worker. Returns results unless background=true, then collect with wait_agent.",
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
			return collect(id === undefined ? [...jobs.keys()] : [id], signal);
		},
	});
}
