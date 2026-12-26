"use client";

import { Activity, Database, Layers3, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { HealthResponse } from "@/lib/health";

type Probe = HealthResponse["database"] | "checking";

const databaseStates = {
  checking: {
    label: "Checking",
    variant: "outline",
    detail: "Contacting the health endpoint.",
  },
  connected: {
    label: "Connected",
    variant: "success",
    detail: "PostgreSQL responded to the health check.",
  },
  not_configured: {
    label: "Not configured",
    variant: "warning",
    detail: "Set DATABASE_URL to connect PostgreSQL.",
  },
  error: {
    label: "Unavailable",
    variant: "danger",
    detail: "The database or health endpoint did not respond as expected.",
  },
} as const;

async function probeDatabase(
  signal?: AbortSignal,
): Promise<HealthResponse["database"]> {
  try {
    const response = await fetch("/api/health", { cache: "no-store", signal });
    if (!response.ok) return "error";
    const { database } = (await response.json()) as HealthResponse;
    return database === "connected" || database === "not_configured"
      ? database
      : "error";
  } catch {
    return "error";
  }
}

export function SystemStatus() {
  const [database, setDatabase] = useState<Probe>("checking");
  const checking = database === "checking";

  useEffect(() => {
    const controller = new AbortController();
    void probeDatabase(controller.signal).then((status) => {
      if (!controller.signal.aborted) setDatabase(status);
    });
    return () => controller.abort();
  }, []);

  const state = databaseStates[database];

  return (
    <section aria-labelledby="system-title" className="mt-10">
      <div className="mb-3 flex items-center justify-between gap-4">
        <h2 id="system-title" className="text-lg font-semibold tracking-tight">
          System status
        </h2>
        <button
          type="button"
          onClick={() => {
            setDatabase("checking");
            void probeDatabase().then(setDatabase);
          }}
          disabled={checking}
          className="inline-flex min-h-9 items-center gap-2 rounded-md px-3 text-sm font-medium text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-55"
        >
          <RefreshCw
            aria-hidden="true"
            className={
              checking ? "size-3.5 motion-safe:animate-spin" : "size-3.5"
            }
          />
          Refresh status
        </button>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <Activity aria-hidden="true" className="size-5 text-[#865134]" />
            <Badge variant="success">
              <span className="size-1.5 rounded-full bg-current" /> Operational
            </Badge>
          </div>
          <h3 className="font-semibold">App status</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Rigour is up and serving this page.
          </p>
        </Card>
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <Database aria-hidden="true" className="size-5 text-[#865134]" />
            <Badge variant={state.variant}>
              <span className="size-1.5 rounded-full bg-current" />
              <span aria-live="polite">{state.label}</span>
            </Badge>
          </div>
          <h3 className="font-semibold">Database status</h3>
          <p className="mt-1 text-sm text-muted-foreground">{state.detail}</p>
        </Card>
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <Layers3 aria-hidden="true" className="size-5 text-[#865134]" />
            <Badge variant="outline">v0.1.0</Badge>
          </div>
          <h3 className="font-semibold">Stack</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Next.js · PostgreSQL · Drizzle · Tailwind
          </p>
        </Card>
      </div>
    </section>
  );
}
