import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

interface ActiveResponse {
	startedAt: number;
	estimatedOutputTokens: number;
	lastRenderedAt: number;
}

const CHARS_PER_ESTIMATED_TOKEN = 4;
const RENDER_INTERVAL_MS = 200;
const STATUS_KEY = "tps";

function responseRate(message: AssistantMessage): number | undefined {
	if (message.usage.output <= 0 || !message.durationMs || message.durationMs <= 0) return undefined;
	return message.usage.output / (message.durationMs / 1000);
}

function formatRate(rate: number): string {
	return rate >= 100 ? rate.toFixed(0) : rate.toFixed(1);
}

function percentile(sorted: number[], fraction: number): number {
	const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
	return sorted[index] ?? 0;
}

export default function (pi: ExtensionAPI) {
	let active: ActiveResponse | undefined;
	let activeTimer: ReturnType<typeof setInterval> | undefined;
	let samples: number[] = [];
	let lastRate: number | undefined;

	const stopTimer = () => {
		if (activeTimer !== undefined) clearInterval(activeTimer);
		activeTimer = undefined;
	};

	const showStatus = (ctx: ExtensionContext, text: string) => {
		ctx.ui.setStatus(STATUS_KEY, ctx.ui.theme.fg("dim", text));
	};

	const renderEstimate = (ctx: ExtensionContext, force = false) => {
		if (!active) return;

		const now = performance.now();
		if (!force && now - active.lastRenderedAt < RENDER_INTERVAL_MS) return;
		active.lastRenderedAt = now;

		const elapsedSeconds = Math.max(0.001, (now - active.startedAt) / 1000);
		const rate = active.estimatedOutputTokens / elapsedSeconds;
		showStatus(ctx, active.estimatedOutputTokens > 0 ? `TPS ~${formatRate(rate)}` : "TPS ~—");
	};

	const showLastRate = (ctx: ExtensionContext) => {
		showStatus(ctx, lastRate === undefined ? "TPS last —" : `TPS last ${formatRate(lastRate)}`);
	};

	const rebuildSamples = (ctx: ExtensionContext) => {
		samples = [];
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type !== "message" || entry.message.role !== "assistant") continue;
			const rate = responseRate(entry.message as AssistantMessage);
			if (rate !== undefined) samples.push(rate);
		}
		lastRate = samples.at(-1);
	};

	pi.on("session_start", async (_event, ctx) => {
		stopTimer();
		active = undefined;
		rebuildSamples(ctx);
		showLastRate(ctx);
	});

	pi.on("session_tree", async (_event, ctx) => {
		stopTimer();
		active = undefined;
		rebuildSamples(ctx);
		showLastRate(ctx);
	});

	pi.on("session_shutdown", async () => {
		stopTimer();
		active = undefined;
	});

	pi.on("message_start", async (event, ctx) => {
		if (event.message.role !== "assistant") return;

		stopTimer();
		active = {
			startedAt: performance.now(),
			estimatedOutputTokens: 0,
			lastRenderedAt: 0,
		};
		renderEstimate(ctx, true);
		activeTimer = setInterval(() => renderEstimate(ctx), RENDER_INTERVAL_MS);
		activeTimer.unref?.();
	});

	pi.on("message_update", async (event, ctx) => {
		if (!active || event.message.role !== "assistant") return;

		const streamEvent = event.assistantMessageEvent;
		if (
			streamEvent.type === "text_delta" ||
			streamEvent.type === "thinking_delta" ||
			streamEvent.type === "toolcall_delta"
		) {
			active.estimatedOutputTokens += streamEvent.delta.length / CHARS_PER_ESTIMATED_TOKEN;
		}

		if (streamEvent.type !== "start" && streamEvent.partial.usage.output > active.estimatedOutputTokens) {
			active.estimatedOutputTokens = streamEvent.partial.usage.output;
		}
		renderEstimate(ctx);
	});

	pi.on("message_end", async (event, ctx) => {
		if (event.message.role !== "assistant") return;

		stopTimer();
		active = undefined;
		const rate = responseRate(event.message as AssistantMessage);
		if (rate !== undefined) {
			samples.push(rate);
			lastRate = rate;
		} else {
			lastRate = undefined;
		}
		showLastRate(ctx);
	});

	pi.registerCommand("tps", {
		description: "Show session token-per-second statistics",
		handler: async (_args, ctx) => {
			if (samples.length === 0) {
				ctx.ui.notify("TPS: no completed responses with token usage in this session", "info");
				return;
			}

			const sorted = [...samples].sort((a, b) => a - b);
			const average = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
			const stats = [
				`min ${formatRate(sorted[0]!)}`,
				`max ${formatRate(sorted.at(-1)!)}`,
				`avg ${formatRate(average)}`,
				`p50 ${formatRate(percentile(sorted, 0.5))}`,
				`p95 ${formatRate(percentile(sorted, 0.95))}`,
				`p99 ${formatRate(percentile(sorted, 0.99))}`,
			].join(" · ");
			ctx.ui.notify(`Session TPS (${samples.length} responses): ${stats}`, "info");
		},
	});
}
