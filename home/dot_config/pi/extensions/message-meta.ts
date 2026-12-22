import {
	AssistantMessageComponent,
	type ExtensionAPI,
	getSettingsListTheme,
	UserMessageComponent,
} from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";

const BASE_ASSISTANT_UPDATE = Symbol.for("pi.baseAssistantUpdate");
const BASE_USER_REBUILD = Symbol.for("pi.baseUserRebuild");

function toMs(value: unknown): number | undefined {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string") {
		const ms = Date.parse(value);
		if (!Number.isNaN(ms)) return ms;
	}
	return undefined;
}

function formatTimestamp(value: string | number): string {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "";
	const now = new Date();
	const sameDay =
		date.getFullYear() === now.getFullYear() &&
		date.getMonth() === now.getMonth() &&
		date.getDate() === now.getDate();
	const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
	return sameDay ? time : `${date.toLocaleDateString([], { month: "short", day: "numeric" })} ${time}`;
}

function formatDuration(ms: number): string {
	const seconds = Math.max(0, ms) / 1000;
	if (seconds < 60) return `${seconds.toFixed(1)}s`;
	const total = Math.floor(seconds);
	const m = Math.floor(total / 60);
	const s = total % 60;
	return m < 60 ? `${m}m ${s}s` : `${Math.floor(m / 60)}h ${m % 60}m ${s}s`;
}

function formatTps(message: any): string | undefined {
	const output = message?.usage?.output;
	const durationMs = message?.durationMs;
	if (typeof output !== "number" || output <= 0 || typeof durationMs !== "number" || durationMs <= 0) {
		return undefined;
	}
	const rate = output / (durationMs / 1000);
	return `TPS ${rate >= 100 ? rate.toFixed(0) : rate.toFixed(1)}`;
}

function createMetaLabel(
	ts: string | number,
	pad: number,
	durationMs?: number,
	tps?: string,
): Text | undefined {
	const formatted = formatTimestamp(ts);
	if (!formatted) return undefined;
	const parts = [formatted];
	if (durationMs !== undefined) parts.push(formatDuration(durationMs));
	if (tps) parts.push(tps);
	const text = parts.join(" · ");
	const label = new Text("", pad, 0);
	const refresh = () => label.setText(getSettingsListTheme().hint(text));
	refresh();
	const origInvalidate = label.invalidate.bind(label);
	label.invalidate = () => {
		refresh();
		origInvalidate();
	};
	return label;
}

export default function (pi: ExtensionAPI) {
	let lastAnchorMs: number | undefined;

	const assistantProto = AssistantMessageComponent.prototype as any;
	const userProto = UserMessageComponent.prototype as any;
	const baseAssistantUpdate = (assistantProto[BASE_ASSISTANT_UPDATE] ??= assistantProto.updateContent);
	const baseUserRebuild = (userProto[BASE_USER_REBUILD] ??= userProto.rebuild);
	const nextAssistantUpdate = assistantProto.updateContent;
	const nextUserRebuild = userProto.rebuild;

	userProto.rebuild = function (...args: unknown[]) {
		const firstBuild = !this._metaBuilt;
		this._metaBuilt = true;
		this.timestamp ??= Date.now();
		if (firstBuild) lastAnchorMs = toMs(this.timestamp);
		const res = nextUserRebuild.apply(this, args);
		const label = createMetaLabel(this.timestamp, this.outputPad);
		if (label) this.children.unshift(label);
		return res;
	};

	assistantProto.updateContent = function (message: any, isStreaming?: boolean) {
		const streaming = isStreaming ?? this.isStreaming;
		if (streaming) {
			this._metaStartMs ??= lastAnchorMs ?? toMs(message?.timestamp) ?? Date.now();
			this._metaLiveTs ??= Date.now();
		}
		const res = nextAssistantUpdate.call(this, message, isStreaming);
		const firstText = this.markdownSlots?.find((s: any) => s.kind === "text")?.markdown;
		if (!firstText) return res;

		if (!streaming && this._metaDurationMs === undefined) {
			const persistedEnd = toMs(this.timestamp);
			const endMs =
				persistedEnd ??
				(this._metaStartMs !== undefined
					? Date.now()
					: toMs(message?.timestamp) !== undefined && typeof message?.durationMs === "number"
						? toMs(message.timestamp)! + message.durationMs
						: toMs(message?.timestamp) ?? Date.now());
			this.timestamp ??= endMs;
			const startMs = this._metaStartMs ?? lastAnchorMs;
			this._metaDurationMs =
				startMs !== undefined && endMs >= startMs ? endMs - startMs : message?.durationMs;
			lastAnchorMs = endMs;
		}

		const idx = this.contentContainer.children.indexOf(firstText);
		const label = createMetaLabel(
			this.timestamp ?? this._metaLiveTs ?? Date.now(),
			this.outputPad,
			streaming ? undefined : this._metaDurationMs,
			streaming ? undefined : formatTps(message),
		);
		if (idx !== -1 && label) this.contentContainer.children.splice(idx, 0, label);
		return res;
	};

	pi.on("session_shutdown", async () => {
		lastAnchorMs = undefined;
		assistantProto.updateContent = baseAssistantUpdate;
		userProto.rebuild = baseUserRebuild;
	});
}
