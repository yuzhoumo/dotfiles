import type { AssistantMessage } from "@earendil-works/pi-ai";

export function responseRate({ usage, durationMs }: AssistantMessage): number | undefined {
	if (usage.output > 0 && durationMs && durationMs > 0) return usage.output * 1000 / durationMs;
}

export function formatRate(rate: number): string {
	return rate.toFixed(rate >= 100 ? 0 : 1);
}
