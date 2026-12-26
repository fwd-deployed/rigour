"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { deploymentStages, type DeploymentStage } from "@/lib/deployments";

export function StageSelect({
  id,
  title,
  stage,
}: {
  id: string;
  title: string;
  stage: DeploymentStage;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useOptimistic(stage);
  const [error, setError] = useState("");

  function move(value: DeploymentStage) {
    setError("");
    startTransition(async () => {
      setSelected(value);
      try {
        const response = await fetch(`/api/deployments/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stage: value }),
        });
        if (!response.ok) {
          setError("Stage could not be updated. Try again.");
          return;
        }
        router.refresh();
      } catch {
        setError("Stage could not be updated. Try again.");
      }
    });
  }

  return (
    <div>
      <select
        aria-label={`Stage for ${title}`}
        value={selected}
        disabled={pending}
        onChange={(event) => move(event.target.value as DeploymentStage)}
        className="w-full rounded-md border border-input bg-card px-2 py-1.5 text-xs font-medium disabled:opacity-60"
      >
        {deploymentStages.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
      {error && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
