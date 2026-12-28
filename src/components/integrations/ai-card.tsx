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

export function AiCard({ settings }: { settings: Settings }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const { active, keys, hosted } = settings;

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
    options: (keyof typeof names)[],
  ) => (
    <label>
      {label}
      <select name={name} defaultValue={settings[name]} className={field}>
        <option value="">
          {hosted ? "Mode default" : "Environment default"}
        </option>
        {options.map((option) => (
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
  const llmOptions: (keyof typeof names)[] = hosted
    ? ["anthropic", "openai"]
    : ["ollama", "anthropic", "openai"];
  const embeddingOptions: (keyof typeof names)[] = hosted
    ? ["openai", "none"]
    : ["ollama", "openai", "none"];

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
          <select name="mode" defaultValue={settings.mode} className={field}>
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
        {select("llmProvider", "Chat provider", llmOptions)}
        <label>
          Chat model
          <input
            name="llmModel"
            defaultValue={settings.llmModel}
            placeholder="Provider default"
            className={field}
          />
        </label>
        {select("embeddingsProvider", "Embeddings provider", embeddingOptions)}
        <label>
          Embeddings model
          <input
            name="embeddingsModel"
            defaultValue={settings.embeddingsModel}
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
