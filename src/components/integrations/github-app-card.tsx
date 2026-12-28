"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card } from "@/components/ui/card";

export function GitHubAppCard({
  installations,
  installable,
}: {
  installations: {
    id: string;
    installationId: string;
    account: string | null;
  }[];
  installable: boolean;
}) {
  const router = useRouter();
  const [failed, setFailed] = useState(false);

  async function disconnect(id: string) {
    const response = await fetch(`/api/github/app/installations/${id}`, {
      method: "DELETE",
    }).catch(() => null);
    setFailed(!response?.ok);
    router.refresh();
  }

  return (
    <Card className="p-5">
      <h2 className="font-semibold">GitHub App</h2>
      <p className="mt-1.5 text-sm text-muted-foreground">
        {installable
          ? "Status updates and repository indexing reach only the repositories the app is installed on."
          : "Not configured. Set the GITHUB_APP_* variables to install it."}
      </p>
      {installations.map(({ id, installationId, account }) => (
        <div key={id} className="mt-3 flex items-center gap-3 text-sm">
          <span className="font-medium">
            {account ?? `Installation ${installationId}`}
          </span>
          <button
            type="button"
            className="underline"
            onClick={() => {
              if (
                window.confirm(
                  "Disconnect this installation? Content indexed through it is deleted.",
                )
              )
                void disconnect(id);
            }}
          >
            Disconnect
          </button>
        </div>
      ))}
      {failed && (
        <p role="alert" className="mt-3 text-sm">
          Could not disconnect. Try again.
        </p>
      )}
      {installable && (
        // A full navigation: the route redirects to github.com.
        <a
          href="/api/github/app/install"
          className="mt-4 inline-block text-sm font-medium underline"
        >
          Install GitHub App
        </a>
      )}
    </Card>
  );
}
