import { expect, it } from "vitest";
import {
  parseDeploymentFields,
  parseDeploymentFilters,
} from "./deployment-validation";

it("validates deployment facets and preserves networking Markdown", () => {
  const networkingStack = "- TLS ingress\n  - Private egress";
  expect(
    parseDeploymentFields({
      deploymentType: "Dedicated SaaS",
      networkingStack,
      connectors: [
        {
          name: " Okta ",
          kind: "SSO",
          endpointOrTarget: "tenant.example",
          status: "Active",
        },
      ],
    }),
  ).toEqual({
    deploymentType: "Dedicated SaaS",
    networkingStack,
    connectors: [
      {
        name: "Okta",
        kind: "SSO",
        endpointOrTarget: "tenant.example",
        status: "Active",
      },
    ],
  });
  expect(
    parseDeploymentFilters(
      new URLSearchParams("cloudProvider=AWS&environment=Production"),
    ),
  ).toMatchObject({ cloudProvider: "AWS", environment: "Production" });
});

it("accepts cleared optional topology fields and empty filters", () => {
  expect(
    parseDeploymentFields({
      region: "",
      connectors: [],
      networkingStack: null,
    }),
  ).toEqual({ region: null, connectors: [], networkingStack: null });
  expect(parseDeploymentFilters(new URLSearchParams())).toEqual({
    accountId: undefined,
    q: undefined,
  });
});

it.each([
  [{ name: " " }, "Name is required."],
  [{ status: "Unknown" }, "Choose a valid status."],
  [{ connectors: [{ name: "Incomplete" }] }, "Connector kind must be text"],
])("rejects invalid fields %j", (fields, message) => {
  expect(() => parseDeploymentFields(fields)).toThrow(message);
});
