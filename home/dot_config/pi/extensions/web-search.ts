import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

function searchKeys() {
	const path = [getAgentDir(), join(homedir(), ".pi", "agent")]
		.map((dir) => join(dir, "web-search.json")).find(existsSync);
	const config = path ? JSON.parse(readFileSync(path, "utf8")) : {};
	if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error(`Invalid config: ${path}`);
	function key(name: string, env: string) {
		const value: unknown = process.env[env] || config[name];
		if (value !== undefined && typeof value !== "string") throw new Error(`Invalid ${name} in ${path}`);
		return value?.trim();
	}
	return {
		brave: key("braveApiKey", "BRAVE_API_KEY"),
		tavily: key("tavilyApiKey", "TAVILY_API_KEY"),
		exa: key("exaApiKey", "EXA_API_KEY"),
	};
}

function withTimeout(signal: AbortSignal | undefined, ms: number) {
	const timeout = AbortSignal.timeout(ms);
	return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function decodeHtmlEntities(text: string): string {
	const named: Record<string, string> = {
		"&amp;": "&",
		"&lt;": "<",
		"&gt;": ">",
		"&quot;": '"',
		"&apos;": "'",
		"&nbsp;": " ",
		"&ndash;": "–",
		"&mdash;": "—",
		"&hellip;": "…",
		"&copy;": "©",
		"&reg;": "®",
	};
	return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
		if (!code.startsWith("#")) return named[entity.toLowerCase()] ?? entity;
		const n = Number(code.slice(1).replace(/^x/i, "0x"));
		return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : entity;
	});
}

function htmlToText(html: string): string {
	let text = html;

	text = text.replace(/<!--[\s\S]*?-->/g, "");
	text = text.replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, "");

	text = text.replace(/<\/(p|div|section|article|header|footer|aside|main|nav|h[1-6]|li|tr|blockquote|pre|dt|dd)>/gi, "\n");
	text = text.replace(/<(br|hr)\b[^>]*\/?>/gi, "\n");
	text = text.replace(/<(li)\b[^>]*>/gi, "\n- ");
	text = text.replace(/<t[dh]\b[^>]*>/gi, " | ");

	text = text.replace(/<[^>]+>/g, "");
	text = decodeHtmlEntities(text);

	return text
		.split(/\r?\n/)
		.map((line) => line.replace(/[ \t]+/g, " ").trim())
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

interface Hit {
	title?: string;
	url?: string;
	description?: string;
	content?: string;
	highlights?: string[];
	text?: string;
}

function formatHits(hits: Hit[] = []) {
	return hits.map((hit, i) => {
		const snippet = hit.description ?? hit.content ?? (hit.highlights?.join("\n   ") || hit.text || "");
		return `${i + 1}. ${hit.title ?? "Untitled"}\n   URL: ${hit.url ?? ""}\n   ${snippet}`.trim();
	}).join("\n\n") || "No results found.";
}

interface RpcResponse {
	id?: number;
	error?: { message?: string };
	result?: { content?: { type: string; text?: string }[]; isError?: boolean };
}

async function rpcResponse(res: Response): Promise<RpcResponse> {
	if (!res.headers.get("content-type")?.toLowerCase().includes("text/event-stream")) return res.json();
	// The server may keep the stream open after replying to this request.
	let pending = "";
	for await (const chunk of res.body!.pipeThrough(new TextDecoderStream())) {
		const events = (pending + chunk).split(/\r?\n\r?\n/);
		pending = events.pop()!;
		for (const event of events) {
			const data = event.split(/\r?\n/).filter((line) => line.startsWith("data:"))
				.map((line) => line.slice(5).trimStart()).join("\n");
			if (!data || data === "[DONE]") continue;
			const reply: RpcResponse = JSON.parse(data);
			if (reply.id === 1 || reply.error) return reply;
		}
	}
	throw new Error("No response from Exa MCP.");
}

async function search(query: string, numResults: number, type: string, signal: AbortSignal) {
	const { brave, tavily, exa } = searchKeys();
	async function request(url: string | URL, headers: Record<string, string>, body?: object) {
		const res = await fetch(url, {
			signal,
			headers: body ? { "Content-Type": "application/json", ...headers } : headers,
			method: body ? "POST" : "GET",
			body: JSON.stringify(body),
		});
		if (!res.ok) {
			await res.body?.cancel();
			throw new Error(`${new URL(url).hostname} HTTP ${res.status}`);
		}
		return res;
	}

	if (brave) {
		const url = new URL("https://api.search.brave.com/res/v1/web/search");
		url.searchParams.set("q", query);
		url.searchParams.set("count", String(numResults));
		const res = await request(url, { Accept: "application/json", "X-Subscription-Token": brave });
		const data = await res.json() as { web?: { results?: Hit[] } };
		return { provider: "brave", text: formatHits(data.web?.results) };
	}
	if (tavily) {
		const res = await request("https://api.tavily.com/search", { Authorization: `Bearer ${tavily}` }, {
			query, max_results: numResults, include_answer: false,
		});
		const data = await res.json() as { results?: Hit[] };
		return { provider: "tavily", text: formatHits(data.results) };
	}
	if (exa) {
		const res = await request("https://api.exa.ai/search", { "x-api-key": exa }, {
			query, numResults, type, contents: { highlights: { maxCharacters: 1200 } },
		});
		const data = await res.json() as { results?: Hit[] };
		return { provider: "exa", text: formatHits(data.results) };
	}

	const res = await request("https://mcp.exa.ai/mcp", { Accept: "application/json, text/event-stream" }, {
		jsonrpc: "2.0", id: 1, method: "tools/call",
		params: { name: "web_search_exa", arguments: { query, numResults, type } },
	});
	const { error, result } = await rpcResponse(res);
	if (error || !result) throw new Error(error?.message ?? "Invalid Exa MCP response.");
	const text = result.content?.filter((part) => part.type === "text").map((part) => part.text).join("\n\n").trim();
	if (result.isError) throw new Error(text || "Exa MCP search failed.");
	return { provider: "exa-mcp", text: text || "No results found." };
}

// Bound decoded downloads separately from the requested length of the extracted text.
async function readPage(res: Response) {
	let remaining = 4 * 1024 * 1024;
	let body = "";
	const decoder = new TextDecoder();
	if (res.body) {
		for await (const chunk of res.body) {
			body += decoder.decode(chunk.subarray(0, remaining), { stream: true });
			remaining -= chunk.length;
			if (remaining < 0) return { body, limited: true };
		}
	}
	return { body: body + decoder.decode(), limited: false };
}

export default function (pi: ExtensionAPI) {
	pi.registerTool({
		name: "web_search",
		label: "Web Search",
		description:
			"Search the web for up-to-date information, documentation, and links. Uses Brave, Tavily, or Exa if configured, or Exa public search with zero config.",
		promptSnippet: "Search the web for documentation, articles, and current information",
		promptGuidelines: ["Use web_search when you need current information from the internet or documentation."],
		parameters: Type.Object({
			query: Type.String({ pattern: "\\S", description: "Search query string" }),
			numResults: Type.Optional(
				Type.Integer({ description: "Number of results to return (1-15, default 5)", minimum: 1, maximum: 15 }),
			),
			type: Type.Optional(Type.Enum(["auto", "fast", "deep"] as const, {
				description: "Search depth mode for Exa (default: auto)",
			})),
		}),

		async execute(_toolCallId, params, signal, onUpdate) {
			const query = params.query.trim();
			const numResults = params.numResults ?? 5;
			const searchType = params.type ?? "auto";
			const combined = withTimeout(signal, 25_000);

			onUpdate?.({
				content: [{ type: "text", text: `Searching the web for "${query}"...` }],
				details: { query, status: "searching" },
			});

			const { provider, text } = await search(query, numResults, searchType, combined);
			return {
				content: [{ type: "text", text }],
				details: { query, provider, numResults },
			};
		},
	});

	pi.registerTool({
		name: "web_fetch",
		label: "Web Fetch",
		description: "Fetch the contents of an HTTP/HTTPS URL and return readable text (or raw text/JSON).",
		promptSnippet: "Fetch and extract readable text from a web page or JSON endpoint",
		promptGuidelines: ["Use web_fetch to read the contents of a specific URL returned by web_search or provided by the user."],
		parameters: Type.Object({
			url: Type.String({ description: "HTTP or HTTPS URL to fetch" }),
			maxChars: Type.Optional(
				Type.Integer({ description: "Maximum characters to return (default 20000)", minimum: 500, maximum: 100000 }),
			),
			raw: Type.Optional(Type.Boolean({ description: "Return raw body without HTML-to-text conversion (default false)" })),
		}),

		async execute(_toolCallId, params, signal, onUpdate) {
			let parsed: URL;
			try {
				parsed = new URL(params.url);
			} catch {
				throw new Error(`Invalid URL: ${params.url}`);
			}
			if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
				throw new Error(`Unsupported protocol: ${parsed.protocol}`);
			}

			const maxChars = params.maxChars ?? 20_000;
			const combined = withTimeout(signal, 30_000);

			onUpdate?.({
				content: [{ type: "text", text: `Fetching ${parsed.href}...` }],
				details: { url: parsed.href, status: "fetching" },
			});

			const res = await fetch(parsed, {
				headers: {
					"User-Agent": "pi-coding-agent/1.0",
					Accept: "text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.8",
				},
				redirect: "follow",
				signal: combined,
			});

			if (!res.ok) {
				await res.body?.cancel();
				throw new Error(`HTTP ${res.status} ${res.statusText} fetching ${parsed.href}`);
			}

			const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
			const { body, limited } = await readPage(res);

			let output = body;
			if (!params.raw && (contentType.includes("text/html") || contentType.includes("application/xhtml+xml") || /^\s*<!doctype html/i.test(body))) {
				output = htmlToText(body);
			}

			const truncated = limited || output.length > maxChars;
			if (limited) {
				output = `${output.slice(0, maxChars)}\n\n[Truncated: page exceeds download limit]`;
			} else if (truncated) {
				output = `${output.slice(0, maxChars)}\n\n[Truncated at ${maxChars} characters; total ${output.length}]`;
			}

			return {
				content: [{ type: "text", text: output || "(empty response)" }],
				details: {
					url: res.url || parsed.href,
					status: res.status,
					contentType,
					truncated,
				},
			};
		},
	});
}
