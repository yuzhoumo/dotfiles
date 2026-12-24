import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
	let lastRequest: string | undefined;

	pi.on("before_provider_request", (event) => {
		lastRequest = JSON.stringify(event.payload, null, 2);
	});

	pi.registerCommand("dump", {
		description: "Show the latest provider request body in chat without adding it to context",
		handler: async (_args, ctx) => {
			ctx.ui.notify(lastRequest ?? "No provider request captured yet.", "info");
		},
	});
}
