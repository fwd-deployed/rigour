import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Breadcrumb } from "@/components/breadcrumb";
import { DeploymentActions } from "@/components/deployments/deployment-actions";
import type { DetailSearch } from "@/components/detail-tabs";
import { IntegrationsPixelIcon, UseCasesPixelIcon } from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import {
  UseCaseLink,
  UseCaseNotes,
} from "@/components/use-cases/use-case-display";
import { isUuid } from "@/lib/accounts";
import { getDeployment, listDeploymentUseCases } from "@/lib/deployment-store";
import {
  connectorFields,
  deploymentFacetKeys,
  deploymentFacets,
} from "@/lib/deployment-topology";
import { queryHref, toSearchParams } from "@/lib/filter-query";
import { hasWorkspaceRole } from "@/lib/rbac";
import { currentUser } from "@/lib/session";
import { getUseCase } from "@/lib/use-case-store";

export default async function DeploymentDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: DetailSearch;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const canEdit = hasWorkspaceRole(user.role, "member");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const deployment = await getDeployment(id);
  if (!deployment) {
    const useCase = await getUseCase(id);
    if (useCase)
      redirect(
        queryHref(
          `/use-cases/${useCase.id}`,
          toSearchParams(await searchParams),
        ),
      );
    notFound();
  }
  const useCases = await listDeploymentUseCases(id, deployment.accountId);
  return (
    <>
      <Breadcrumb
        parent={{ href: "/deployments", label: "Deployments" }}
        current={deployment.name}
      />
      <header className="my-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold [overflow-wrap:anywhere] sm:text-4xl">
            {deployment.name}
          </h1>
          <Link
            href={`/accounts/${deployment.accountId}?tab=deployments`}
            className="text-sm text-link hover:underline"
          >
            {deployment.account.name}
          </Link>
        </div>
        {canEdit && <DeploymentActions deployment={deployment} accounts={[]} />}
      </header>
      <div className="space-y-3">
        <Card className="p-5">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {[
              ...deploymentFacetKeys.map((key) => [
                deploymentFacets[key].label,
                deployment[key],
              ]),
              ["Region", deployment.region ?? "Not set"],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm font-semibold [overflow-wrap:anywhere]">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </Card>
        <UseCaseNotes
          title="Networking stack"
          value={deployment.networkingStack}
        />
        <Card className="space-y-3 p-5">
          <h2 className="font-semibold">Connectors and private links</h2>
          {deployment.connectors.length ? (
            <ul className="grid gap-3 sm:grid-cols-2">
              {deployment.connectors.map((connector, index) => (
                <li
                  key={index}
                  className="rounded-md border border-border p-3 [overflow-wrap:anywhere]"
                >
                  <h3 className="font-semibold">{connector.name}</h3>
                  <dl className="space-y-1 text-sm">
                    {connectorFields.slice(1).map(([key, label]) => (
                      <div key={key}>
                        <dt className="inline text-muted-foreground">
                          {label}:{" "}
                        </dt>
                        <dd className="inline">{connector[key]}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              compact
              icon={IntegrationsPixelIcon}
              title="No connectors or private links."
              description="Nothing is plugged in yet."
            />
          )}
        </Card>
        <UseCaseNotes
          title="Security and compliance notes"
          value={deployment.securityAndComplianceNotes}
        />
        <Card className="space-y-3 p-5">
          <h2 className="font-semibold">Linked Use Cases</h2>
          {useCases.length ? (
            <ul className="space-y-2">
              {useCases.map((useCase) => (
                <li
                  key={useCase.id}
                  className="flex flex-wrap items-baseline gap-x-2"
                >
                  <UseCaseLink id={useCase.id} title={useCase.title} />
                  <span className="text-xs text-muted-foreground">
                    {useCase.stage}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              compact
              icon={UseCasesPixelIcon}
              title="No use cases linked yet."
              description="Link a use case to see what runs on this deployment."
            />
          )}
        </Card>
      </div>
    </>
  );
}
