import { getCurrentWorkspaceId } from "@/db/workspaces";
import { isHostedMode } from "../deployment-mode";
import { getExtensions } from "../extensions/registry";
import type { AiConfig } from "./config";
import {
  AiQuotaError,
  AiSecurityError,
  baseUrl,
  officialEndpoints,
  postJson,
} from "./http";

export type Prompt = { system: string; user: string };
export type Message = { role: "user" | "assistant"; content: string };
export type Tool = { name: string; description: string; parameters: object };
export type ToolCall = { name: string; input: unknown };
export type Chat = { system: string; messages: Message[]; tools?: Tool[] };

const timeout = 180_000;
const maxTokens = 1024;

type FunctionCall = { function: { name: string; arguments: unknown } };
type UsageCounts = { inputTokens?: number; outputTokens?: number };

function functionCalls(calls: FunctionCall[] | undefined): ToolCall[] {
  return (calls ?? []).map(({ function: { name, arguments: input } }) => {
    if (typeof input !== "string") return { name, input };
    try {
      return { name, input: JSON.parse(input) as unknown };
    } catch {
      return { name, input: null };
    }
  });
}

// Predictable answers and tool calls without a model.
function mock({ messages, tools }: Chat) {
  const user = messages.at(-1)!.content;
  const request = user.split("Question: ").at(-1)!.split("\n")[0];
  if (
    tools?.length &&
    /^(please )?(create|add|log|draft|remind)\b/i.test(request)
  ) {
    const title = request.split(": ").slice(1).join(": ") || request;
    const call = /follow[- ]?up|remind/i.test(request)
      ? { name: "propose_follow_up", input: { summary: title } }
      : /\b(log|note|activity)\b/i.test(request)
        ? { name: "propose_activity", input: { kind: "Note", summary: title } }
        : { name: "propose_ask", input: { title } };
    return { text: "", calls: [call] };
  }
  const quote = /<source id="1"[^>]*>\n([^\n]*)/.exec(user)?.[1] ?? "";
  return { text: `According to the indexed context: ${quote} [1]`, calls: [] };
}

async function request(
  config: AiConfig,
  chat: Chat,
): Promise<{ text: string; calls: ToolCall[]; usage?: UsageCounts }> {
  const { provider, model, baseUrl: configuredBaseUrl } = config.llm;
  const { system, tools = [] } = chat;
  const messages = [{ role: "system", content: system }, ...chat.messages];
  const functions = tools.length
    ? { tools: tools.map((tool) => ({ type: "function", function: tool })) }
    : {};
  if (provider === "mock") return mock(chat);
  if (provider === "ollama") {
    if (isHostedMode())
      throw new AiSecurityError("Ollama is not available in hosted mode.");
    const result = await postJson<{
      message: { content: string; tool_calls?: FunctionCall[] };
      prompt_eval_count?: number;
      eval_count?: number;
    }>(
      `${baseUrl(configuredBaseUrl ?? process.env.OLLAMA_BASE_URL, "http://127.0.0.1:11434")}/api/chat`,
      // Ollama's default window can truncate the retrieved sources.
      {
        model,
        messages,
        ...functions,
        stream: false,
        options: { num_ctx: 8192 },
      },
      {},
      timeout,
    );
    return {
      text: result.message.content,
      calls: functionCalls(result.message.tool_calls),
      usage: {
        inputTokens: result.prompt_eval_count,
        outputTokens: result.eval_count,
      },
    };
  }
  if (provider === "anthropic") {
    const key = config.anthropicKey();
    if (!key) throw new Error("No Anthropic API key is configured.");
    const result = await postJson<{
      content: {
        type: string;
        text?: string;
        name?: string;
        input?: unknown;
      }[];
      usage?: { input_tokens?: number; output_tokens?: number };
    }>(
      `${baseUrl(configuredBaseUrl, officialEndpoints.anthropic)}/v1/messages`,
      {
        model,
        max_tokens: maxTokens,
        system,
        messages: chat.messages,
        ...(tools.length && {
          tools: tools.map(({ name, description, parameters }) => ({
            name,
            description,
            input_schema: parameters,
          })),
        }),
      },
      { "x-api-key": key, "anthropic-version": "2023-06-01" },
      timeout,
    );
    return {
      text: result.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join(""),
      calls: result.content.flatMap((block) =>
        block.type === "tool_use"
          ? [{ name: block.name!, input: block.input }]
          : [],
      ),
      usage: {
        inputTokens: result.usage?.input_tokens,
        outputTokens: result.usage?.output_tokens,
      },
    };
  }
  const key = config.openaiKey();
  if (!key) throw new Error("No OpenAI API key is configured.");
  const result = await postJson<{
    choices: {
      message: { content: string | null; tool_calls?: FunctionCall[] };
    }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  }>(
    `${baseUrl(configuredBaseUrl ?? process.env.OPENAI_BASE_URL, officialEndpoints.openai)}/chat/completions`,
    { model, messages, ...functions },
    { Authorization: `Bearer ${key}` },
    timeout,
  );
  const { message } = result.choices[0];
  return {
    text: message.content ?? "",
    calls: functionCalls(message.tool_calls),
    usage: {
      inputTokens: result.usage?.prompt_tokens,
      outputTokens: result.usage?.completion_tokens,
    },
  };
}

export async function converse(config: AiConfig, chat: Chat) {
  const workspaceId = config.workspaceId ?? getCurrentWorkspaceId() ?? "";
  const ai = getExtensions().ai;
  const resolved = await ai.resolveConfig(workspaceId, config);
  const decision = await ai.authorize(workspaceId, "llm");
  if (!decision.allowed) throw new AiQuotaError(decision.reason);

  const { text, calls, usage } = await request(resolved, chat);
  try {
    await ai.recordUsage(workspaceId, {
      kind: "llm",
      provider: resolved.llm.provider,
      model: resolved.llm.model,
      ...(usage?.inputTokens !== undefined && {
        inputTokens: usage.inputTokens,
      }),
      ...(usage?.outputTokens !== undefined && {
        outputTokens: usage.outputTokens,
      }),
    });
  } catch (cause) {
    console.error(
      "Failed to record LLM usage.",
      cause instanceof Error ? cause.message : "",
    );
  }

  const answer = text?.trim() ?? "";
  if (!answer && !calls.length)
    throw new Error("The model returned an empty answer.");
  return { text: answer, calls };
}

export async function complete(config: AiConfig, { system, user }: Prompt) {
  const { text } = await converse(config, {
    system,
    messages: [{ role: "user", content: user }],
  });
  return text;
}
