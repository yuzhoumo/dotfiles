import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { formatRate, responseRate } from "./lib/rate.ts";

function samples(ctx: ExtensionContext): number[] {
	const rates = [];
	for (const entry of ctx.sessionManager.getBranch()) {
		if (entry.type !== "message" || entry.message.role !== "assistant") continue;
		const rate = responseRate(entry.message);
		if (rate !== undefined) rates.push(rate);
	}
	return rates;
}

function show(ctx: ExtensionContext, label: string, rate?: number) {
	const text = `TPS ${label}${rate === undefined ? "-" : formatRate(rate)}`;
	ctx.ui.setStatus("tps", ctx.ui.theme.fg("dim", text));
}

export default function (pi: ExtensionAPI) {
	let timer: ReturnType<typeof setInterval> | undefined;
	let lastRate: number | undefined;
	let estimated = 0;

	function stop() {
		clearInterval(timer);
		timer = undefined;
	}

	function restore(_event: unknown, ctx: ExtensionContext) {
		stop();
		lastRate = samples(ctx).at(-1);
		show(ctx, "last ", lastRate);
	}

	pi.on("session_start", restore);
	pi.on("session_tree", restore);
	pi.on("session_shutdown", stop);

	pi.on("message_start", ({ message }, ctx) => {
		if (message.role !== "assistant") return;
		stop();
		estimated = 0;
		const start = performance.now();
		show(ctx, "~");
		timer = setInterval(() => {
			if (estimated) show(ctx, "~", estimated * 1000 / (performance.now() - start));
		}, 200);
		timer.unref();
	});

	pi.on("message_update", ({ message, assistantMessageEvent: event }) => {
		if (!timer || message.role !== "assistant") return;
		if ("delta" in event) estimated += event.delta.length / 4;
		estimated = Math.max(estimated, message.usage.output);
	});

	pi.on("message_end", ({ message }, ctx) => {
		if (message.role !== "assistant") return;
		stop();
		lastRate = responseRate(message) ?? lastRate;
		show(ctx, "last ", lastRate);
	});

	pi.registerCommand("tps", {
		description: "Show session token-per-second statistics",
		handler: async (_args, ctx) => {
			const sorted = samples(ctx).sort((a, b) => a - b);
			const n = sorted.length;
			if (!n) {
				ctx.ui.notify("TPS: no completed responses with token usage in this session", "info");
				return;
			}
			const stats = [
				`min ${formatRate(sorted[0]!)}`,
				`max ${formatRate(sorted[n - 1]!)}`,
				`avg ${formatRate(sorted.reduce((sum, value) => sum + value, 0) / n)}`,
				...[50, 95, 99].map((p) => `p${p} ${formatRate(sorted[Math.ceil(n * p / 100) - 1]!)}`),
			];
			ctx.ui.notify(`Session TPS (${n} responses): ${stats.join(" · ")}`, "info");
		},
	});
}
