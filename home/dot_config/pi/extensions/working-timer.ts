import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

function formatElapsed(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	const h = Math.floor(total / 3600);
	const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
	const s = String(total % 60).padStart(2, "0");
	return h > 0 ? `${String(h).padStart(2, "0")}:${m}:${s}` : `${m}:${s}`;
}

export default function (pi: ExtensionAPI) {
	let startedAt: number | undefined;
	let timer: ReturnType<typeof setInterval> | undefined;
	let lastText = "";

	const stop = () => {
		if (timer !== undefined) clearInterval(timer);
		timer = undefined;
		startedAt = undefined;
	};

	const render = (ctx: ExtensionContext) => {
		const text = `Working (${formatElapsed(startedAt ? Date.now() - startedAt : 0)})`;
		if (text === lastText) return;
		lastText = text;
		ctx.ui.setWorkingMessage(text);
	};

	const start = (ctx: ExtensionContext) => {
		startedAt ??= Date.now();
		render(ctx);
		if (timer !== undefined) return;
		timer = setInterval(() => render(ctx), 250);
		timer.unref?.();
	};

	pi.on("session_start", async (_event, ctx) => {
		stop();
		lastText = "";
		render(ctx);
	});

	pi.on("before_agent_start", async (_event, ctx) => start(ctx));
	pi.on("agent_start", async (_event, ctx) => start(ctx));

	pi.on("agent_settled", async (_event, ctx) => {
		stop();
		lastText = "";
		render(ctx);
	});

	pi.on("session_shutdown", async (_event, ctx) => {
		stop();
		ctx.ui.setWorkingMessage();
	});
}
