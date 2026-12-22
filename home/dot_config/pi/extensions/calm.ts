import {
	AssistantMessageComponent,
	type ExtensionAPI,
	ToolExecutionComponent,
} from "@earendil-works/pi-coding-agent";

const BASE_TOOL_RENDER = Symbol.for("pi.baseToolRender");
const BASE_ASSISTANT_UPDATE = Symbol.for("pi.baseAssistantUpdate");
const EMPTY_OVERRIDES = new Map<number, boolean>();

export default function (pi: ExtensionAPI) {
	let calm = false;

	const toolProto = ToolExecutionComponent.prototype as any;
	const assistantProto = AssistantMessageComponent.prototype as any;
	const baseToolRender = (toolProto[BASE_TOOL_RENDER] ??= toolProto.render);
	const baseAssistantUpdate = (assistantProto[BASE_ASSISTANT_UPDATE] ??= assistantProto.updateContent);
	const nextToolRender = toolProto.render;
	const nextAssistantUpdate = assistantProto.updateContent;

	toolProto.render = function (width: number) {
		return calm ? [] : nextToolRender.call(this, width);
	};

	assistantProto.updateContent = function (...args: unknown[]) {
		if (!calm) return nextAssistantUpdate.apply(this, args);
		const prevHide = this.hideThinkingBlock;
		const prevLabel = this.hiddenThinkingLabel;
		const prevOverrides = this.thinkingVisibilityOverrides;
		this.hideThinkingBlock = true;
		this.hiddenThinkingLabel = "";
		this.thinkingVisibilityOverrides = EMPTY_OVERRIDES;
		try {
			return nextAssistantUpdate.apply(this, args);
		} finally {
			this.hideThinkingBlock = prevHide;
			this.hiddenThinkingLabel = prevLabel;
			this.thinkingVisibilityOverrides = prevOverrides;
		}
	};

	pi.on("session_shutdown", async () => {
		calm = false;
		toolProto.render = baseToolRender;
		assistantProto.updateContent = baseAssistantUpdate;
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
