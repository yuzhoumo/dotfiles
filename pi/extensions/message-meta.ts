import type { AssistantMessage } from "@earendil-works/pi-ai";
import {
	AssistantMessageComponent,
	type ExtensionAPI,
	getSettingsListTheme,
	ToolExecutionComponent,
	UserMessageComponent,
} from "@earendil-works/pi-coding-agent";
import { type Container, type Markdown, Text } from "@earendil-works/pi-tui";
import { formatRate, responseRate } from "./lib/rate.ts";
import { patch } from "./lib/ui.ts";

// Pi's public renderers do not expose the built-in message layout or thinking controls.
interface MessageView {
	timestamp?: string;
	outputPad: number;
}
interface AssistantView extends MessageView {
	isStreaming: boolean;
	lastMessage: AssistantMessage;
	contentContainer: Container;
	markdownSlots: { kind: string; markdown: Markdown }[];
}
interface UserView extends MessageView, Container {
	rebuild(): void;
}

function timestamp(view: MessageView, fallback: number) {
	const ms = Date.parse(view.timestamp ?? "");
	return Number.isFinite(ms) ? ms : fallback;
}

function formatDuration(ms: number): string {
	if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
	const minutes = Math.floor(ms / 60000);
	const hours = Math.floor(minutes / 60);
	return `${hours ? `${hours}h ` : ""}${minutes % 60}m ${Math.floor(ms / 1000) % 60}s`;
}

const clock = new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const calendar = new Intl.DateTimeFormat([], { month: "short", day: "numeric" });

function label(pad: number, ms: number, duration?: number, rate?: number) {
	const date = new Date(ms);
	const today = date.toDateString() === new Date().toDateString();
	const parts = [(today ? "" : `${calendar.format(date)} `) + clock.format(date)];
	if (duration !== undefined) parts.push(formatDuration(duration));
	if (rate !== undefined) parts.push(`TPS ${formatRate(rate)}`);
	return new Text(parts.join(" · "), pad, 0, getSettingsListTheme().hint);
}

export default function (pi: ExtensionAPI) {
	let calm = false;
	let anchor: number | undefined;
	const times = new WeakMap<object, { ms: number; duration?: number }>();

	function resetAnchor() {
		anchor = undefined;
	}
	pi.on("session_start", resetAnchor);
	pi.on("session_tree", resetAnchor);

	patch(pi, ToolExecutionComponent.prototype, "render", (render) => function (this: ToolExecutionComponent, width) {
		return calm ? [] : render.call(this, width);
	});

	const user = UserMessageComponent.prototype as unknown as UserView;
	patch(pi, user, "rebuild", (rebuild) => function (this: UserView) {
		rebuild.call(this);
		let timing = times.get(this);
		if (!timing) {
			anchor = timestamp(this, Date.now());
			timing = { ms: anchor };
			times.set(this, timing);
		}
		this.children.unshift(label(this.outputPad, timing.ms));
	});

	patch(pi, AssistantMessageComponent.prototype, "updateContent", (update) => function (
		this: AssistantMessageComponent, message: AssistantMessage, streaming?: boolean,
	) {
		const view = this as unknown as AssistantView;
		// Filter only the rendered copy. Pi replays lastMessage when calm mode is toggled.
		const display = calm ? { ...message, content: message.content.filter((part) => part.type !== "thinking") } : message;
		update.call(this, display, streaming);
		if (calm) view.lastMessage = message;

		const first = view.markdownSlots?.find((slot) => slot.kind === "text");
		if (!first) return;
		const children = view.contentContainer.children;
		const index = children.indexOf(first.markdown);
		if (index < 0) return;
		let timing = times.get(this);
		if (view.isStreaming) {
			timing ??= { ms: Date.now() };
		} else if (timing?.duration === undefined) {
			const started = message.timestamp ?? Date.now();
			const ms = timestamp(view, timing ? Date.now() : started + (message.durationMs ?? 0));
			const start = anchor ?? started;
			timing = { ms, duration: ms >= start ? ms - start : message.durationMs ?? 0 };
			anchor = ms;
		}
		times.set(this, timing);
		const rate = view.isStreaming ? undefined : responseRate(message);
		children.splice(index, 0, label(view.outputPad, timing.ms, timing.duration, rate));
	});

	pi.registerCommand("calm", {
		description: "Toggle calm mode (hide tool calls and thinking)",
		handler: async (_args, ctx) => {
			calm = !calm;
			ctx.ui.setStatus("calm", calm ? ctx.ui.theme.fg("accent", "calm") : undefined);
			ctx.ui.setHiddenThinkingLabel();
		},
	});
}
