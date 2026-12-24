import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// Pi can discover extensions without starting a UI, including inside worker sessions.
export function patch<T, K extends keyof T>(pi: ExtensionAPI, target: T, key: K, wrap: (original: T[K]) => T[K]) {
	let restore: (() => void) | undefined;
	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui" || restore) return;
		const original = target[key];
		const replacement = wrap(original);
		target[key] = replacement;
		restore = () => {
			if (target[key] === replacement) target[key] = original;
		};
	});
	pi.on("session_shutdown", () => {
		restore?.();
		restore = undefined;
	});
}
