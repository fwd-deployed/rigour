import type { AiConfig } from "./config";
import { baseUrl, postJson } from "./http";

export type Prompt = { system: string; user: string };
export type Message = { role: "user" | "assistant"; content: string };
export type Tool = { name: string; description: string; parameters: object };
export type ToolCall = { name: string; input: unknown };
export type Chat = { system: string; messages: Message[]; tools?: Tool[] };

const timeout = 180_000;
const maxTokens = 1024;

type FunctionCall = { function: { name: string; arguments: unknown } };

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
): Promise<{ text: string; calls: ToolCall[] }> {
  const { provider, model } = config.llm;
  const { system, tools = [] } = chat;
  const messages = [{ role: "system", content: system }, ...chat.messages];
  const functions = tools.length
    ? { tools: tools.map((tool) => ({ type: "function", function: tool })) }
    : {};
  if (provider === "mock") return mock(chat);
  if (provider === "ollama") {
    const { message } = await postJson<{
      message: { content: string; tool_calls?: FunctionCall[] };
    }>(
      `${baseUrl(process.env.OLLAMA_BASE_URL, "http://127.0.0.1:11434")}/api/chat`,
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
      text: message.content,
      calls: functionCalls(message.tool_calls),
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
    }>(
      "https://api.anthropic.com/v1/messages",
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
    };
  }
  const key = config.openaiKey();
  if (!key) throw new Error("No OpenAI API key is configured.");
  const result = await postJson<{
    choices: {
      message: { content: string | null; tool_calls?: FunctionCall[] };
    }[];
  }>(
    `${baseUrl(process.env.OPENAI_BASE_URL, "https://api.openai.com/v1")}/chat/completions`,
    { model, messages, ...functions },
    { Authorization: `Bearer ${key}` },
    timeout,
  );
  const { message } = result.choices[0];
  return {
    text: message.content ?? "",
    calls: functionCalls(message.tool_calls),
  };
}

export async function converse(config: AiConfig, chat: Chat) {
  const { text, calls } = await request(config, chat);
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
