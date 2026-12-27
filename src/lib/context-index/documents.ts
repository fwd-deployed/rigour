import type { Deployment } from "@/db/schema";
import type { SourceDocument } from "./adapters";

const maxChunk = 1500;
const maxChunks = 200;

/** Splits Markdown at headings and blank lines, repeating the title per chunk. */
export function chunkDocument({ title, text }: SourceDocument) {
  const blocks = text
    .replaceAll("\0", "")
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}|\n(?=#{1,6}\s)/)
    .flatMap((block) => block.match(/[\s\S]{1,1500}/g) ?? [])
    .filter((block) => block.trim());
  const chunks: string[] = [];
  let current = "";
  for (const block of blocks) {
    if (current && current.length + block.length > maxChunk) {
      chunks.push(current);
      current = "";
    }
    current += current ? `\n\n${block}` : block;
  }
  if (current) chunks.push(current);
  return chunks.slice(0, maxChunks).map((chunk) => `${title}\n\n${chunk}`);
}

export function deploymentDocument(
  deployment: Deployment,
  account: string,
  useCases: { title: string; stage: string }[],
): SourceDocument {
  const lines = [
    `Account: ${account}`,
    `Deployment type: ${deployment.deploymentType}`,
    `Environment: ${deployment.environment}`,
    `Status: ${deployment.status}`,
    `Cloud provider: ${deployment.cloudProvider}`,
    deployment.region && `Region: ${deployment.region}`,
    deployment.networkingStack &&
      `Networking stack: ${deployment.networkingStack}`,
    ...deployment.connectors.map(
      ({ name, kind, endpointOrTarget, status }) =>
        `Connector: ${name} (${kind}), endpoint ${endpointOrTarget}, status ${status}`,
    ),
    deployment.securityAndComplianceNotes &&
      `Security and compliance: ${deployment.securityAndComplianceNotes}`,
    ...useCases.map(({ title, stage }) => `Use case: ${title} (${stage})`),
  ];
  return {
    sourceId: deployment.id,
    sourceUrl: `/deployments/${deployment.id}`,
    title: `Deployment topology: ${deployment.name}`,
    text: lines.filter(Boolean).join("\n"),
  };
}
