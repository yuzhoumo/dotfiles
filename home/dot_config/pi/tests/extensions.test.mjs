// Node 24+: npm install --no-save --no-package-lock @earendil-works/pi-coding-agent@1.10.0
// node --test home/dot_config/pi/tests/extensions.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { stripVTControlCharacters } from "node:util";
import {
	AgentSession, AssistantMessageComponent, FooterComponent, initTheme, SessionManager, ToolExecutionComponent, UserMessageComponent,
} from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { Check } from "typebox/value";
import footer from "../extensions/context-tokens.ts";
import messages from "../extensions/message-meta.ts";
import agents from "../extensions/subagent.ts";
import tps from "../extensions/tps-status.ts";
import web from "../extensions/web-search.ts";
import timer from "../extensions/working-timer.ts";

initTheme("dark");

function load(t, extension, ctx = {}, api = {}) {
	const events = {}, commands = {}, tools = {}, sent = [];
	extension({
		on: (name, fn) => (events[name] ??= []).push(fn),
		registerCommand: (name, cmd) => commands[name] = () => cmd.handler("", ctx),
		registerTool: (tool) => tools[tool.name] = (params, signal) => tool.execute("test", params, signal, undefined, ctx),
		sendMessage: (msg) => sent.push(msg.content),
		...api,
	});
	const emit = (name, event = {}) => Promise.all((events[name] ?? []).map((fn) => fn({ type: name, ...event }, ctx)));
	t.after(() => emit("session_shutdown"));
	return { emit, commands, tools, sent };
}

const message = {
	role: "assistant", timestamp: 1000, durationMs: 2000, usage: { output: 50 }, stopReason: "stop",
	content: [{ type: "thinking", thinking: "reasoning" }, { type: "text", text: "answer" }],
};

test("message patches only run in the TUI and survive redraws, calm toggles and reload", async (t) => {
	const original = AssistantMessageComponent.prototype.updateContent;
	const tools = ToolExecutionComponent.prototype.render;
	const ctx = {
		mode: "rpc",
		ui: {
			theme: { fg: (_, text) => text }, setStatus() {},
			setHiddenThinkingLabel: () => view.setHiddenThinkingLabel("Thinking..."),
		},
	};
	const { emit, commands } = load(t, messages, ctx);
	await emit("session_start");
	assert.equal(AssistantMessageComponent.prototype.updateContent, original);
	ctx.mode = "tui";
	await emit("session_start");
	const user = new UserMessageComponent("hi", undefined, 1, [], "id", new Date(0).toISOString());
	const view = new AssistantMessageComponent(message);
	const render = () => stripVTControlCharacters(view.render(80).join("\n"));
	user.setOutputPad(2);
	view.invalidate();
	assert.match(render(), /reasoning.*3\.0s.*TPS 25\.0.*answer/s);
	await commands.calm();
	assert.doesNotMatch(render(), /reasoning|Thinking/);
	assert.deepEqual(ToolExecutionComponent.prototype.render(80), []);
	await commands.calm();
	assert.match(render(), /reasoning/);
	assert.equal(render().match(/TPS/g).length, 1);
	await emit("session_shutdown");
	assert.equal(AssistantMessageComponent.prototype.updateContent, original);
	assert.equal(ToolExecutionComponent.prototype.render, tools);
	await emit("session_start");
	const live = new AssistantMessageComponent();
	live.updateContent(message, true);
	live.updateContent(message, true);
	assert.doesNotMatch(live.render(80).join(""), /TPS/);
	live.updateContent(message, false);
	assert.equal(live.render(80).join("").match(/TPS/g).length, 1);
});

test("assistant timing does not span branches or sessions", async (t) => {
	const { emit } = load(t, messages, { mode: "tui" });
	await emit("session_start");
	for (const event of ["session_tree", "session_start"]) {
		new UserMessageComponent("earlier", undefined, 1, [], "id", new Date(0).toISOString());
		if (event === "session_start") await emit("session_shutdown");
		await emit(event);
		const view = new AssistantMessageComponent({ ...message, timestamp: 60000 });
		assert.match(view.render(80).join(""), /2\.0s/);
	}
});

test("token counts keep the built-in footer within the terminal width", async (t) => {
	const { emit } = load(t, footer, { mode: "tui" });
	await emit("session_start");
	const view = new FooterComponent({
		state: {}, sessionManager: SessionManager.inMemory(),
		getContextUsage: () => ({ tokens: 9999, percent: 0.1, contextWindow: 10000000 }),
	}, { getGitBranch() {}, getAvailableProviderCount: () => 1, getExtensionStatuses: () => new Map() });
	for (let width = 10; width <= 60; width++) assert.ok(visibleWidth(view.render(width)[1]) <= width);
	assert.match(stripVTControlCharacters(view.render(60)[1]), /10\.0k\/10M .*no-model$/);
});

test("TPS ignores missing measurements and follows the selected branch", async (t) => {
	let branch = [{ type: "message", message }];
	let status, notice;
	const { emit, commands } = load(t, tps, {
		sessionManager: { getBranch: () => branch },
		ui: { theme: { fg: (_, text) => text }, setStatus: (_, text) => status = text, notify: (text) => notice = text },
	});
	await emit("session_start");
	await emit("message_start", { message });
	await emit("message_update", { message, assistantMessageEvent: { type: "done", message } });
	await emit("message_end", { message: { ...message, durationMs: 0 } });
	assert.equal(status, "TPS last 25.0");
	await commands.tps();
	assert.match(notice, /1 responses.*p95 25\.0/);
	branch = [];
	await emit("session_tree");
	await commands.tps();
	assert.match(notice, /no completed responses/);
});

test("working time spans retries and resets when the agent settles", async (t) => {
	t.mock.timers.enable({ apis: ["setInterval"] });
	let now = 0, text;
	t.mock.method(performance, "now", () => now);
	const { emit } = load(t, timer, { ui: { setWorkingMessage: (value) => text = value } });
	await emit("before_agent_start");
	now = 1000;
	await emit("agent_start");
	now = 3601000;
	t.mock.timers.tick(1000);
	assert.equal(text, "Working (01:00:01)");
	await emit("agent_settled");
	t.mock.timers.tick(1000);
	assert.equal(text, "Working (00:00)");
	await emit("session_shutdown");
	assert.equal(text, undefined);
});

test("worker tools are explicit selections, not modifiers of Pi's default tools", () => {
	let schema;
	agents({ on() {}, registerTool(tool) { if (tool.name === "subagent") schema = tool.parameters; } });
	const valid = (tools) => Check(schema, { tasks: [{ task: "review", tools }] });
	assert.ok(valid(["read", "web_fetch"]));
	assert.ok(!valid(["+read"]));
	assert.ok(!valid(["-bash"]));
});

test("a worker can only be collected once and cannot resume another branch", async (t) => {
	let idle = false;
	const { tools, emit, sent } = load(t, agents, { cwd: process.cwd(), modelRegistry: { getAll: () => [] }, isIdle: () => idle });
	const start = () => tools.subagent({ tasks: ["task"], background: true });
	await start();
	const first = tools.wait_agent({ id: 1 });
	await assert.rejects(tools.wait_agent({ id: 1 }), /No outstanding/);
	assert.match((await first).content[0].text, /Unknown subagent model/);
	await start();
	await emit("session_before_tree");
	await emit("session_tree");
	idle = true;
	await emit("agent_settled");
	assert.deepEqual(sent, []);
	await start();
	await new Promise(setImmediate);
	assert.match(sent[0], /Agent 3 failed/);
});

test("tree navigation accounts for completed worker turns on the original branch", { timeout: 5000 }, async (t) => {
	const cwd = agentDir(t);
	const parent = SessionManager.inMemory(cwd);
	const target = parent.appendMessage({ role: "user", content: "other", timestamp: 0 });
	parent.resetLeaf();
	const source = parent.appendMessage({ role: "user", content: "current", timestamp: 1 });
	const model = { provider: "test", id: "worker", input: ["text"], contextWindow: 8192 };
	const started = Promise.withResolvers();
	const pending = Promise.withResolvers();
	t.mock.method(AgentSession.prototype, "prompt", async function () {
		this.sessionManager.appendMessage({ ...message, provider: model.provider, model: model.id });
		started.resolve();
		return pending.promise;
	});
	t.mock.method(AgentSession.prototype, "abort", () => pending.reject(new Error("cancelled")));
	const { tools, emit } = load(t, agents, {
		cwd, model, modelRegistry: { getAll: () => [model] }, isProjectTrusted: () => false, isIdle: () => true,
	}, {
		getAllTools: () => [],
		appendUsage: ({ kind, provider, model, usage }) => parent.appendUsage(kind, provider, model, usage),
		sendMessage: ({ content }) => started.reject(new Error(content)),
	});
	await tools.subagent({ tasks: [{ task: "test", model: model.id, tools: [] }], background: true });
	await started.promise;
	await emit("session_before_tree");
	parent.branch(target);
	await emit("session_tree");
	const usage = parent.getEntries().find((entry) => entry.type === "usage");
	assert.equal(usage.parentId, source);
	assert.equal(usage.usage.output, 50);
});

function agentDir(t) {
	const dir = mkdtempSync(join(tmpdir(), "pi-test-"));
	t.after(() => rmSync(dir, { recursive: true }));
	t.mock.property(process, "env", { HOME: dir, PI_CODING_AGENT_DIR: dir });
	return dir;
}

function searchTools(t, fetch) {
	const dir = agentDir(t);
	t.mock.method(globalThis, "fetch", fetch);
	return { ...load(t, web).tools, config: join(dir, "web-search.json") };
}

test("search uses Pi's configured directory, passes Exa depth and respects provider priority", async (t) => {
	const { config, web_search } = searchTools(t, (url, options) => {
		if (url instanceof URL) return Response.json({ web: { results: [{ description: "brave hit" }] } });
		assert.equal(JSON.parse(options.body).type, "deep");
		return Response.json({ results: [{ highlights: [], text: "fallback" }] });
	});
	writeFileSync(config, JSON.stringify({ exaApiKey: "test" }));
	const result = await web_search({ query: "test", type: "deep" });
	assert.equal(result.details.provider, "exa");
	assert.match(result.content[0].text, /fallback/);
	process.env.BRAVE_API_KEY = "test";
	assert.match((await web_search({ query: "test" })).content[0].text, /brave hit/);
	writeFileSync(config, "null");
	await assert.rejects(web_search({ query: "test" }), /Invalid config/);
});

test("Exa accepts JSON containing data: and multiline SSE without waiting for disconnect", { timeout: 2000 }, async (t) => {
	const result = { content: [{ type: "text", text: "data: value" }] };
	let stream = false, cancelled = false;
	const { web_search } = searchTools(t, () => stream ? new Response(new ReadableStream({
		start(controller) {
			controller.enqueue(Buffer.from('data:{"id":2,"result":{}}\r\n\r\ndata:{"id":1,\r'));
			controller.enqueue(Buffer.from(`\ndata: "result":${JSON.stringify(result)}}\r\n\r\n`));
		},
		cancel() { cancelled = true; },
	}), { headers: { "Content-Type": "text/event-stream" } }) : Response.json({ id: 1, result }));
	for (stream of [false, true]) assert.equal((await web_search({ query: "test" })).content[0].text, "data: value");
	assert.ok(cancelled);
});

test("web fetch decodes entities once, tolerates invalid Unicode and bounds downloads", async (t) => {
	let page = "<p>&amp;#65; &#65; &#x42; &#99999999; &#x110000;</p>";
	const { web_fetch } = searchTools(t, () => new Response(page, { headers: { "Content-Type": "Text/HTML" } }));
	const url = "https://example.com";
	assert.equal((await web_fetch({ url })).content[0].text, "&#65; A B &#99999999; &#x110000;");
	assert.equal((await web_fetch({ url, raw: true })).content[0].text, page);
	page = "a".repeat(5 * 1024 * 1024);
	const result = await web_fetch({ url, raw: true, maxChars: 500 });
	assert.equal(result.details.truncated, true);
	assert.match(result.content[0].text, /^a{500}\s+.*download limit/);
});
