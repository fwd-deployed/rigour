import type { AiConfig } from "./config";
import { baseUrl, postJson } from "./http";

export type Prompt = { system: string; user: string };

const timeout = 180_000;
const maxTokens = 1024;

async function request(config: AiConfig, { system, user }: Prompt) {
  const { provider, model } = config.llm;
  const messages = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
  if (provider === "mock")
    // Quotes the first source, so answers are predictable without a model.
    return `According to the indexed context: ${/<source id="1"[^>]*>\n([^\n]*)/.exec(user)?.[1] ?? ""} [1]`;
  if (provider === "ollama") {
    const result = await postJson<{ message: { content: string } }>(
      `${baseUrl(process.env.OLLAMA_BASE_URL, "http://127.0.0.1:11434")}/api/chat`,
      // Ollama's default window can truncate the retrieved sources.
      { model, messages, stream: false, options: { num_ctx: 8192 } },
      {},
      timeout,
    );
    return result.message.content;
  }
  if (provider === "anthropic") {
    const key = config.anthropicKey();
    if (!key) throw new Error("No Anthropic API key is configured.");
    const result = await postJson<{
      content: { type: string; text?: string }[];
    }>(
      "https://api.anthropic.com/v1/messages",
      {
        model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: user }],
      },
      { "x-api-key": key, "anthropic-version": "2023-06-01" },
      timeout,
    );
    return result.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("");
  }
  const key = config.openaiKey();
  if (!key) throw new Error("No OpenAI API key is configured.");
  const result = await postJson<{
    choices: { message: { content: string } }[];
  }>(
    `${baseUrl(process.env.OPENAI_BASE_URL, "https://api.openai.com/v1")}/chat/completions`,
    { model, messages },
    { Authorization: `Bearer ${key}` },
    timeout,
  );
  return result.choices[0].message.content;
}

export async function complete(config: AiConfig, prompt: Prompt) {
  const answer = (await request(config, prompt))?.trim();
  if (!answer) throw new Error("The model returned an empty answer.");
  return answer;
}
