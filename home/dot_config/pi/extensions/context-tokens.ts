import { type ExtensionAPI, FooterComponent, type SessionStats } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { patch } from "./lib/ui.ts";

function formatTokens(count: number): string {
	if (count < 1000) return count.toString();
	const unit = count < 1000000 ? 1000 : 1000000;
	return (count / unit).toFixed(count < unit * 10 ? 1 : 0) + (unit === 1000 ? "k" : "M");
}

export default function (pi: ExtensionAPI) {
	patch(pi, FooterComponent.prototype, "render", (render) => function (this: FooterComponent, width) {
		const lines = render.call(this, width);
		// Reuse the footer's cached usage instead of scanning the branch every frame.
		const footer = this as unknown as { getSessionStats?(): Pick<SessionStats, "contextUsage"> };
		const usage = footer.getSessionStats?.().contextUsage;
		if (!lines[1] || usage?.tokens == null || usage.percent == null) return lines;
		const percent = `${usage.percent.toFixed(1)}%`;
		if (!lines[1].includes(`${percent}/`)) return lines;
		const tokens = formatTokens(usage.tokens);
		const updated = lines[1].replace(`${percent}/`, `${tokens}/`)
			.replace(/ {2,}/, (gap) => " ".repeat(Math.max(2, gap.length + percent.length - tokens.length)));
		const copy = [...lines];
		copy[1] = truncateToWidth(updated, width, "");
		return copy;
	});
}
