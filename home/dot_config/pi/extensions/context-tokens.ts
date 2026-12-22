import { type ExtensionAPI, FooterComponent } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

const BASE_FOOTER_RENDER = Symbol.for("pi.baseFooterRender");

function formatTokens(count: number): string {
	if (count < 1000) return count.toString();
	if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 1000000) return `${Math.round(count / 1000)}k`;
	if (count < 10000000) return `${(count / 1000000).toFixed(1)}M`;
	return `${Math.round(count / 1000000)}M`;
}

export default function (pi: ExtensionAPI) {
	const footerProto = FooterComponent.prototype as any;
	const baseFooterRender = (footerProto[BASE_FOOTER_RENDER] ??= footerProto.render);
	const nextFooterRender = footerProto.render;

	footerProto.render = function (width: number): string[] {
		const lines: string[] = nextFooterRender.call(this, width);
		const usage = this.getSessionStats?.()?.contextUsage;
		if (!lines[1] || usage?.tokens == null || usage?.percent == null) return lines;
		const win = formatTokens(usage.contextWindow ?? this.session?.state?.model?.contextWindow ?? 0);
		const oldStr = `${usage.percent.toFixed(1)}%/${win}`;
		const newStr = `${formatTokens(usage.tokens)}/${win}`;
		if (!lines[1].includes(oldStr)) return lines;
		const origWidth = visibleWidth(lines[1]);
		let updated = lines[1].replace(oldStr, newStr);
		const diff = origWidth - visibleWidth(updated);
		if (diff > 0) {
			updated = updated.replace(/ {2,}/, (spaces) => spaces + " ".repeat(diff));
		} else if (diff < 0) {
			updated = updated.replace(/ {3,}/, (spaces) =>
				spaces.slice(0, Math.max(2, spaces.length + diff)),
			);
			if (visibleWidth(updated) > width) updated = truncateToWidth(updated, width, "");
		}
		const copy = [...lines];
		copy[1] = updated;
		return copy;
	};

	pi.on("session_shutdown", async () => {
		footerProto.render = baseFooterRender;
	});
}
