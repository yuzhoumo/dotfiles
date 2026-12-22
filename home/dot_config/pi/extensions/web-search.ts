import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

interface WebSearchConfig {
	braveApiKey?: string;
	tavilyApiKey?: string;
	exaApiKey?: string;
}

function loadConfig(): WebSearchConfig {
	const configPath = path.join(os.homedir(), ".pi", "agent", "web-search.json");
	try {
		if (!fs.existsSync(configPath)) return {};
		const raw = fs.readFileSync(configPath, "utf8");
		return JSON.parse(raw) as WebSearchConfig;
	} catch {
		return {};
	}
}

function combineSignals(userSignal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
	const timeoutSignal = AbortSignal.timeout(timeoutMs);
	if (!userSignal) return timeoutSignal;
	return AbortSignal.any([userSignal, timeoutSignal]);
}

function decodeHtmlEntities(text: string): string {
	const named: Record<string, string> = {
		"&amp;": "&",
		"&lt;": "<",
		"&gt;": ">",
		"&quot;": '"',
		"&#39;": "'",
		"&apos;": "'",
		"&nbsp;": " ",
		"&ndash;": "–",
		"&mdash;": "—",
		"&hellip;": "…",
		"&copy;": "©",
		"&reg;": "®",
	};
	return text
		.replace(/&(amp|lt|gt|quot|apos|nbsp|ndash|mdash|hellip|copy|reg|#39);/gi, (m) => named[m.toLowerCase()] ?? m)
		.replace(/&#(\d+);/g, (_, code) => {
			const n = Number(code);
			return Number.isFinite(n) ? String.fromCodePoint(n) : _;
		})
		.replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
			const n = Number.parseInt(hex, 16);
			return Number.isFinite(n) ? String.fromCodePoint(n) : _;
		});
}

function htmlToText(html: string): string {
	let text = html;
	// Remove non-content blocks
	text = text.replace(/<!--[\s\S]*?-->/g, "");
	text = text.replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
	// Preserve line breaks for block-level elements
	text = text.replace(/<\/(p|div|section|article|header|footer|aside|main|nav|h[1-6]|li|tr|blockquote|pre|dt|dd)>/gi, "\n");
	text = text.replace(/<(br|hr)\b[^>]*\/?>/gi, "\n");
	text = text.replace(/<(li)\b[^>]*>/gi, "\n- ");
	text = text.replace(/<t[dh]\b[^>]*>/gi, " | ");
	// Strip remaining tags
	text = text.replace(/<[^>]+>/g, "");
	text = decodeHtmlEntities(text);
	// Normalize whitespace per line and collapse blank lines
	return text
		.split(/\r?\n/)
		.map((line) => line.replace(/[ \t]+/g, " ").trim())
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

async function searchBrave(query: string, numResults: number, apiKey: string, signal: AbortSignal): Promise<string> {
	const url = new URL("https://api.search.brave.com/res/v1/web/search");
	url.searchParams.set("q", query);
	url.searchParams.set("count", String(numResults));

	const res = await fetch(url, {
		headers: {
			Accept: "application/json",
			"X-Subscription-Token": apiKey,
		},
		signal,
	});
	if (!res.ok) {
		throw new Error(`Brave Search HTTP ${res.status}: ${await res.text()}`);
	}
	const data = (await res.json()) as {
		web?: { results?: Array<{ title?: string; url?: string; description?: string }> };
	};
	const results = data.web?.results ?? [];
	if (results.length === 0) return "No results found.";
	return results
		.map((r, i) => `${i + 1}. ${r.title ?? "Untitled"}\n   URL: ${r.url ?? ""}\n   ${r.description ?? ""}`.trim())
		.join("\n\n");
}

async function searchTavily(query: string, numResults: number, apiKey: string, signal: AbortSignal): Promise<string> {
	const res = await fetch("https://api.tavily.com/search", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${apiKey}`,
		},
		body: JSON.stringify({
			query,
			max_results: numResults,
			include_answer: false,
		}),
		signal,
	});
	if (!res.ok) {
		throw new Error(`Tavily Search HTTP ${res.status}: ${await res.text()}`);
	}
	const data = (await res.json()) as {
		results?: Array<{ title?: string; url?: string; content?: string }>;
	};
	const results = data.results ?? [];
	if (results.length === 0) return "No results found.";
	return results
		.map((r, i) => `${i + 1}. ${r.title ?? "Untitled"}\n   URL: ${r.url ?? ""}\n   ${r.content ?? ""}`.trim())
		.join("\n\n");
}

async function searchExaApi(query: string, numResults: number, apiKey: string, signal: AbortSignal): Promise<string> {
	const res = await fetch("https://api.exa.ai/search", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"x-api-key": apiKey,
		},
		body: JSON.stringify({
			query,
			numResults,
			contents: {
				highlights: { maxCharacters: 1200 },
			},
		}),
		signal,
	});
	if (!res.ok) {
		throw new Error(`Exa Search HTTP ${res.status}: ${await res.text()}`);
	}
	const data = (await res.json()) as {
		results?: Array<{ title?: string; url?: string; highlights?: string[]; text?: string }>;
	};
	const results = data.results ?? [];
	if (results.length === 0) return "No results found.";
	return results
		.map((r, i) => {
			const snippet = r.highlights?.join("\n   ") ?? r.text ?? "";
			return `${i + 1}. ${r.title ?? "Untitled"}\n   URL: ${r.url ?? ""}\n   ${snippet}`.trim();
		})
		.join("\n\n");
}

async function searchExaMcp(
	query: string,
	numResults: number,
	searchType: "auto" | "fast" | "deep",
	signal: AbortSignal,
): Promise<string> {
	const res = await fetch("https://mcp.exa.ai/mcp", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: {
				name: "web_search_exa",
				arguments: {
					query,
					numResults,
					type: searchType,
				},
			},
		}),
		signal,
	});

	if (!res.ok) {
		throw new Error(`Exa MCP HTTP ${res.status}: ${await res.text()}`);
	}

	const raw = await res.text();
	const contentType = res.headers.get("content-type") ?? "";

	let payload: {
		error?: { message?: string };
		result?: { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
	} | null = null;

	if (contentType.includes("text/event-stream") || raw.includes("data: ")) {
		const dataLines = raw
			.split(/\r?\n/)
			.filter((line) => line.startsWith("data: "))
			.map((line) => line.slice(6).trim())
			.filter((line) => line && line !== "[DONE]");
		for (let i = dataLines.length - 1; i >= 0; i--) {
			try {
				payload = JSON.parse(dataLines[i]);
				if (payload?.result || payload?.error) break;
			} catch {
				// ignore partial lines
			}
		}
	} else {
		payload = JSON.parse(raw);
	}

	if (!payload) {
		throw new Error("Empty or unparseable response from Exa MCP.");
	}
	if (payload.error) {
		throw new Error(payload.error.message ?? "Exa MCP returned an error.");
	}

	const text = (payload.result?.content ?? [])
		.filter((c) => c.type === "text" && typeof c.text === "string")
		.map((c) => c.text as string)
		.join("\n\n")
		.trim();

	if (payload.result?.isError) {
		throw new Error(text || "Exa MCP search failed.");
	}

	return text || "No results found.";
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
			query: Type.String({ description: "Search query string" }),
			numResults: Type.Optional(
				Type.Number({ description: "Number of results to return (1-15, default 5)", minimum: 1, maximum: 15 }),
			),
			type: Type.Optional(
				Type.Union([Type.Literal("auto"), Type.Literal("fast"), Type.Literal("deep")], {
					description: "Search depth mode for Exa (default: auto)",
				}),
			),
		}),

		async execute(_toolCallId, params, signal, onUpdate) {
			const query = params.query.trim();
			const numResults = Math.min(15, Math.max(1, Math.round(params.numResults ?? 5)));
			const searchType = params.type ?? "auto";
			const combined = combineSignals(signal, 25_000);

			onUpdate?.({
				content: [{ type: "text", text: `Searching the web for "${query}"...` }],
				details: { query, status: "searching" },
			});

			const cfg = loadConfig();
			const braveKey = process.env.BRAVE_API_KEY || cfg.braveApiKey;
			const tavilyKey = process.env.TAVILY_API_KEY || cfg.tavilyApiKey;
			const exaKey = process.env.EXA_API_KEY || cfg.exaApiKey;

			let provider = "exa-mcp";
			let text: string;

			if (braveKey) {
				provider = "brave";
				text = await searchBrave(query, numResults, braveKey, combined);
			} else if (tavilyKey) {
				provider = "tavily";
				text = await searchTavily(query, numResults, tavilyKey, combined);
			} else if (exaKey) {
				provider = "exa";
				text = await searchExaApi(query, numResults, exaKey, combined);
			} else {
				text = await searchExaMcp(query, numResults, searchType, combined);
			}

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
				Type.Number({ description: "Maximum characters to return (default 20000)", minimum: 500, maximum: 100000 }),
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

			const maxChars = Math.min(100_000, Math.max(500, Math.round(params.maxChars ?? 20_000)));
			const combined = combineSignals(signal, 30_000);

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
				throw new Error(`HTTP ${res.status} ${res.statusText} fetching ${parsed.href}`);
			}

			const contentType = res.headers.get("content-type") ?? "";
			const body = await res.text();

			let output = body;
			if (!params.raw && (contentType.includes("text/html") || contentType.includes("application/xhtml+xml") || /^\s*<!doctype html/i.test(body))) {
				output = htmlToText(body);
			}

			const truncated = output.length > maxChars;
			if (truncated) {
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
