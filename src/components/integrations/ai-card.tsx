"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { contextButton } from "@/components/context/index-button";
import { Card } from "@/components/ui/card";
import type { getAiSettings } from "@/lib/ai/settings";

type Settings = Awaited<ReturnType<typeof getAiSettings>>;

const field =
  "mt-1 w-full rounded-md border border-border bg-card px-3 py-1.5 text-sm";
const names = {
  ollama: "Ollama (local)",
  anthropic: "Anthropic",
  openai: "OpenAI",
  mock: "Mock",
  none: "Off (keyword search only)",
};
const modeNames = {
  managed: "Managed (default)",
  byok: "Bring your own key (BYOK)",
  ollama: "Ollama (local)",
};

function keyHint({ saved, environment }: Settings["keys"]["openai"]) {
  if (saved) return "Saved. Leave blank to keep it.";
  return environment ? "Set in the environment." : "Not set.";
}

/** The providers each mode honours; the server ignores any other choice. */
export function providerOptions(mode: string, hosted: boolean) {
  const llm: (keyof typeof names)[] =
    mode === "managed"
      ? []
      : mode === "ollama"
        ? ["ollama"]
        : hosted
          ? ["anthropic", "openai"]
          : ["ollama", "anthropic", "openai"];
  const embeddings: (keyof typeof names)[] =
    mode === "managed"
      ? ["none"]
      : mode === "ollama"
        ? ["ollama", "none"]
        : hosted
          ? ["openai", "none"]
          : ["ollama", "openai", "none"];
  return { llm, embeddings };
}

type Choice = { provider: string; model: string };

// A model name belongs to its provider, so both are dropped together.
export function fitChoice(
  choice: Choice,
  from: string,
  mode: string,
  options: (keyof typeof names)[],
  ollamaByDefault: boolean,
) {
  if (
    choice.provider &&
    !options.includes(choice.provider as keyof typeof names)
  )
    return { provider: "", model: "" };
  // A blank provider may stand for a cloud default, along with its model.
  const cloudModel =
    mode === "ollama" &&
    from !== "ollama" &&
    !choice.provider &&
    !ollamaByDefault;
  return mode === "managed" || cloudModel ? { ...choice, model: "" } : choice;
}

/** The model to show after the provider select changes. */
export function chooseProvider(
  mode: string,
  current: Choice,
  saved: Choice,
  provider: string,
): Choice {
  // In Ollama mode, the mode default is Ollama.
  const name = (value: string) =>
    mode === "ollama" && !value ? "ollama" : value;
  const match = [current, saved].find(
    (choice) => name(choice.provider) === name(provider),
  );
  return { provider, model: match?.model ?? "" };
}

export function AiCard({ settings }: { settings: Settings }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const { active, keys, hosted } = settings;
  const [mode, setMode] = useState<string>(settings.mode);
  const savedLlm = {
    provider: settings.llmProvider,
    model: settings.llmModel,
  };
  const savedEmbeddings = {
    provider: settings.embeddingsProvider,
    model: settings.embeddingsModel,
  };
  const fitLlm = (choice: Choice, from: string, next: string) =>
    fitChoice(
      choice,
      from,
      next,
      providerOptions(next, hosted).llm,
      settings.ollamaByDefault.llm,
    );
  const fitEmbeddings = (choice: Choice, from: string, next: string) =>
    fitChoice(
      choice,
      from,
      next,
      providerOptions(next, hosted).embeddings,
      settings.ollamaByDefault.embeddings,
    );
  const [llm, setLlm] = useState(() =>
    fitLlm(savedLlm, settings.mode, settings.mode),
  );
  const [embeddings, setEmbeddings] = useState(() =>
    fitEmbeddings(savedEmbeddings, settings.mode, settings.mode),
  );
  const options = providerOptions(mode, hosted);
  const managed = mode === "managed";

  function changeMode(next: string) {
    setMode(next);
    setLlm((choice) => fitLlm(choice, mode, next));
    setEmbeddings((choice) => fitEmbeddings(choice, mode, next));
  }

  async function save(body: object, form?: HTMLFormElement) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/settings/ai", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      // Secrets should not stay in the page.
      form
        ?.querySelectorAll<HTMLInputElement>("input[type=password]")
        .forEach((input) => (input.value = ""));
      setMessage(
        result.reembedTriggered
          ? "AI settings saved. Re-embedding workspace context in the background."
          : "AI settings saved.",
      );
      router.refresh();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    void save(Object.fromEntries(new FormData(form)), form);
  }

  // The stored choices, so removing a key does not submit unsaved edits.
  function current() {
    const {
      mode,
      llmProvider,
      llmModel,
      llmBaseUrl,
      embeddingsProvider,
      embeddingsModel,
      embeddingsBaseUrl,
    } = settings;
    return {
      mode,
      llmProvider,
      llmModel,
      ...(hosted ? {} : { llmBaseUrl, embeddingsBaseUrl }),
      embeddingsProvider,
      embeddingsModel,
    };
  }

  const select = (
    name: "llmProvider" | "embeddingsProvider",
    label: string,
    value: string,
    onChange: (provider: string) => void,
    choices: (keyof typeof names)[],
  ) => (
    <label>
      {label}
      <select
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={field}
      >
        <option value="">
          {hosted || managed || mode === "ollama"
            ? "Mode default"
            : "Environment default"}
        </option>
        {choices.map((option) => (
          <option key={option} value={option}>
            {names[option]}
          </option>
        ))}
      </select>
    </label>
  );

  const modeOptions: (keyof typeof modeNames)[] = hosted
    ? ["managed", "byok"]
    : ["ollama", "byok", "managed"];

  return (
    <Card className="p-5">
      <h2 className="font-semibold">AI provider</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Mode: {modeNames[settings.activeMode]}. Answers use{" "}
        {names[active.llm.provider]} ({active.llm.model}). Embeddings use{" "}
        {names[active.embeddings.provider]}
        {active.embeddings.model && ` (${active.embeddings.model})`}. Anthropic
        and OpenAI receive the questions and indexed customer content.
      </p>
      <form
        onSubmit={submit}
        className="mt-3 grid gap-3 text-sm sm:grid-cols-2"
      >
        <label className="sm:col-span-2">
          AI mode
          <select
            name="mode"
            value={mode}
            onChange={(event) => changeMode(event.target.value)}
            className={field}
          >
            <option value="">
              {hosted ? "Hosted default (Managed)" : "Environment default"}
            </option>
            {modeOptions.map((option) => (
              <option key={option} value={option}>
                {modeNames[option]}
              </option>
            ))}
          </select>
        </label>
        {managed && (
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Managed mode chooses the providers and models. Embeddings can still
            be turned off.
          </p>
        )}
        {select(
          "llmProvider",
          "Chat provider",
          llm.provider,
          (provider) =>
            setLlm(
              chooseProvider(
                mode,
                llm,
                fitLlm(savedLlm, settings.mode, mode),
                provider,
              ),
            ),
          options.llm,
        )}
        <label>
          Chat model
          <input
            name="llmModel"
            value={llm.model}
            onChange={(event) => setLlm({ ...llm, model: event.target.value })}
            disabled={managed}
            placeholder="Provider default"
            className={field}
          />
        </label>
        {select(
          "embeddingsProvider",
          "Embeddings provider",
          embeddings.provider,
          (provider) =>
            setEmbeddings(
              chooseProvider(
                mode,
                embeddings,
                fitEmbeddings(savedEmbeddings, settings.mode, mode),
                provider,
              ),
            ),
          options.embeddings,
        )}
        <label>
          Embeddings model
          <input
            name="embeddingsModel"
            value={embeddings.model}
            onChange={(event) =>
              setEmbeddings({ ...embeddings, model: event.target.value })
            }
            disabled={managed}
            placeholder="Provider default"
            className={field}
          />
        </label>
        {!hosted && (
          <>
            <label>
              Chat base URL
              <input
                name="llmBaseUrl"
                defaultValue={settings.llmBaseUrl}
                placeholder="Provider default"
                className={field}
              />
            </label>
            <label>
              Embeddings base URL
              <input
                name="embeddingsBaseUrl"
                defaultValue={settings.embeddingsBaseUrl}
                placeholder="Provider default"
                className={field}
              />
            </label>
          </>
        )}
        {(
          [
            ["anthropic", "Anthropic API key"],
            ["openai", "OpenAI API key"],
          ] as const
        ).map(([name, label]) => (
          <div key={name}>
            <label>
              {label}
              <input
                name={`${name}ApiKey`}
                type="password"
                autoComplete="off"
                className={field}
              />
            </label>
            <p className="mt-1 text-xs text-muted-foreground">
              {keyHint(keys[name])}{" "}
              {keys[name].saved && (
                <button
                  type="button"
                  className="text-link hover:underline"
                  onClick={() =>
                    save({ ...current(), [`${name}ApiKey`]: null })
                  }
                >
                  Remove {label}
                </button>
              )}
            </p>
          </div>
        ))}
        <div className="sm:col-span-2">
          <button type="submit" disabled={busy} className={contextButton}>
            Save AI settings
          </button>
        </div>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">
        Switching the embeddings model triggers a background workspace re-embed.
      </p>
      {message && (
        <p role="status" className="mt-2 text-sm">
          {message}
        </p>
      )}
    </Card>
  );
}
