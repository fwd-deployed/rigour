import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { AiCard, chooseProvider, fitChoice, providerOptions } from "./ai-card";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

type Settings = Parameters<typeof AiCard>[0]["settings"];

function render(overrides: Partial<Settings>) {
  const settings: Settings = {
    hosted: false,
    mode: "",
    activeMode: "ollama",
    ollamaByDefault: { llm: true, embeddings: true },
    llmProvider: "",
    llmModel: "",
    llmBaseUrl: "",
    embeddingsProvider: "",
    embeddingsModel: "",
    embeddingsBaseUrl: "",
    active: {
      llm: { provider: "ollama", model: "llama3.2" },
      embeddings: { provider: "ollama", model: "nomic-embed-text" },
    },
    keys: {
      anthropic: { saved: false, environment: false },
      openai: { saved: false, environment: false },
    },
    reembed: null,
    ...overrides,
  };
  return renderToStaticMarkup(<AiCard settings={settings} />);
}

const selected = (markup: string, name: string) =>
  markup
    .match(new RegExp(`<select name="${name}".*?</select>`))?.[0]
    .match(/<option value="([^"]*)" selected=""/)?.[1];

const input = (markup: string, name: string) =>
  markup.match(new RegExp(`<input[^>]* name="${name}"[^>]*>`))?.[0];

it.each([
  ["", false, ["ollama", "anthropic", "openai"], ["ollama", "openai", "none"]],
  [
    "byok",
    false,
    ["ollama", "anthropic", "openai"],
    ["ollama", "openai", "none"],
  ],
  ["ollama", false, ["ollama"], ["ollama", "none"]],
  ["managed", false, [], ["none"]],
  ["", true, ["anthropic", "openai"], ["openai", "none"]],
  ["byok", true, ["anthropic", "openai"], ["openai", "none"]],
  ["managed", true, [], ["none"]],
])(
  "offers the providers mode %j honours (hosted: %s)",
  (mode, hosted, llm, embeddings) => {
    expect(providerOptions(mode, hosted)).toEqual({ llm, embeddings });
  },
);

it("drops saved providers and models that conflict with Ollama mode", () => {
  const markup = render({
    mode: "ollama",
    llmProvider: "anthropic",
    llmModel: "claude-sonnet-4-5",
    embeddingsProvider: "openai",
    embeddingsModel: "text-embedding-3-small",
  });
  expect(selected(markup, "mode")).toBe("ollama");
  expect(selected(markup, "llmProvider")).toBe("");
  expect(selected(markup, "embeddingsProvider")).toBe("");
  expect(input(markup, "llmModel")).toContain('value=""');
  expect(input(markup, "embeddingsModel")).toContain('value=""');
});

it("locks the models in managed mode and keeps embeddings off", () => {
  const markup = render({
    mode: "managed",
    llmProvider: "openai",
    llmModel: "gpt-4o",
    embeddingsProvider: "none",
  });
  expect(selected(markup, "llmProvider")).toBe("");
  expect(selected(markup, "embeddingsProvider")).toBe("none");
  for (const name of ["llmModel", "embeddingsModel"]) {
    expect(input(markup, name)).toContain('disabled=""');
    expect(input(markup, name)).toContain('value=""');
  }
});

it("keeps a saved choice that the mode honours", () => {
  const markup = render({
    mode: "byok",
    llmProvider: "anthropic",
    llmModel: "claude-custom",
    embeddingsProvider: "ollama",
  });
  expect(selected(markup, "llmProvider")).toBe("anthropic");
  expect(selected(markup, "embeddingsProvider")).toBe("ollama");
  expect(input(markup, "llmModel")).toContain('value="claude-custom"');
});

it.each([
  ["", "ollama"],
  ["ollama", ""],
])(
  "keeps a custom model in Ollama mode when the provider goes from %j to %j",
  (from, to) => {
    const current = { provider: from, model: "qwen3" };
    expect(chooseProvider("ollama", current, current, to)).toEqual({
      provider: to,
      model: "qwen3",
    });
  },
);

it("restores the saved Ollama model after embeddings were off", () => {
  const saved = { provider: "", model: "mxbai-embed-large" };
  const off = chooseProvider("ollama", saved, saved, "none");
  expect(off.model).toBe("");
  expect(chooseProvider("ollama", off, saved, "ollama").model).toBe(
    "mxbai-embed-large",
  );
});

it("drops the model when the provider changes outside Ollama mode", () => {
  const current = { provider: "", model: "custom" };
  expect(chooseProvider("byok", current, current, "ollama").model).toBe("");
});

it("drops a cloud default's model on the way to Ollama", () => {
  const { llm } = providerOptions("ollama", false);
  const saved = { provider: "", model: "gpt-4o" };
  const switched = fitChoice(saved, "byok", "ollama", llm, false);
  expect(switched).toEqual({ provider: "", model: "" });
  expect(chooseProvider("ollama", switched, switched, "ollama").model).toBe("");
});

it("keeps the model when the environment default is already Ollama", () => {
  const { llm } = providerOptions("ollama", false);
  const saved = { provider: "", model: "qwen3" };
  expect(fitChoice(saved, "byok", "ollama", llm, true)).toEqual(saved);
});

it("keeps a model typed for an Ollama default over a saved cloud choice", () => {
  const { llm } = providerOptions("ollama", false);
  const draft = { provider: "", model: "qwen3" };
  expect(fitChoice(draft, "", "ollama", llm, true)).toEqual(draft);
});

it("drops a cloud model typed after leaving Ollama mode", () => {
  const { llm } = providerOptions("ollama", false);
  const draft = { provider: "", model: "gpt-4o" };
  expect(fitChoice(draft, "", "ollama", llm, false).model).toBe("");
});
