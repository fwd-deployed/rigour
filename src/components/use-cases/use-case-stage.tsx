"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { useCaseStages, type UseCaseStage } from "@/lib/use-cases";

const progression = useCaseStages.filter((stage) => stage !== "Paused");

export function StageProgress({ stage }: { stage: UseCaseStage }) {
  const reached = progression.indexOf(stage as (typeof progression)[number]);
  if (reached < 0) return null;
  return (
    <span aria-hidden className="mt-1.5 flex gap-0.5">
      {progression.map((step, index) => (
        <span
          key={step}
          data-reached={index <= reached}
          className="h-1.5 flex-1 rounded-[1px] bg-track data-[reached=true]:bg-rigour-fern"
        />
      ))}
    </span>
  );
}

export function StageSelect({
  canEdit,
  id,
  title,
  stage,
}: {
  canEdit: boolean;
  id: string;
  title: string;
  stage: UseCaseStage;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useOptimistic(stage);
  const [error, setError] = useState("");

  function move(value: UseCaseStage) {
    setError("");
    startTransition(async () => {
      setSelected(value);
      try {
        const response = await fetch(`/api/use-cases/${id}`, {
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

  if (!canEdit)
    return (
      <div className="text-xs">
        {stage}
        <StageProgress stage={stage} />
      </div>
    );

  return (
    <div>
      <select
        aria-label={`Stage for ${title}`}
        value={selected}
        disabled={pending}
        onChange={(event) => move(event.target.value as UseCaseStage)}
        className="w-full rounded-md border border-input bg-card px-2 py-1.5 text-xs font-medium disabled:opacity-60"
      >
        {useCaseStages.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
      <StageProgress stage={selected} />
      {error && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
