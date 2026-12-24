import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

function formatElapsed(ms: number): string {
	const seconds = Math.floor(ms / 1000);
	const hours = Math.floor(seconds / 3600);
	const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
	if (hours) parts.unshift(hours);
	return parts.map((value) => String(value).padStart(2, "0")).join(":");
}

export default function (pi: ExtensionAPI) {
	let timer: ReturnType<typeof setInterval> | undefined;

	function start(_event: unknown, ctx: ExtensionContext) {
		if (timer) return;
		const start = performance.now();
		timer = setInterval(() => ctx.ui.setWorkingMessage(`Working (${formatElapsed(performance.now() - start)})`), 1000);
		timer.unref();
	}

	function reset(event: { type: string }, ctx: ExtensionContext) {
		clearInterval(timer);
		timer = undefined;
		ctx.ui.setWorkingMessage(event.type === "session_shutdown" ? undefined : "Working (00:00)");
	}

	pi.on("session_start", reset);
	pi.on("before_agent_start", start);
	pi.on("agent_start", start);
	pi.on("agent_settled", reset);
	pi.on("session_shutdown", reset);
}
