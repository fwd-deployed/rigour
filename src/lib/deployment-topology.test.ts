import { expect, it } from "vitest";
import { readDeploymentFormFields } from "./deployment-topology";

const connector = {
  name: "PrivateLink",
  kind: "Private link",
  endpointOrTarget: "internal.example",
  status: "Active",
};

it("only patches changed fields and ignores connector editor IDs and line ending changes", () => {
  const initial = {
    name: "Production",
    status: "Active",
    networkingStack: "Ingress\r\nEgress",
    connectors: [connector],
  };
  const form = new FormData();
  form.set("name", initial.name);
  form.set("networkingStack", "Ingress\nEgress");
  form.set("status", "Degraded");
  const row = { ...connector, key: 3 };
  expect(readDeploymentFormFields(form, [row], initial)).toEqual({
    status: "Degraded",
  });
  form.set("status", initial.status);
  expect(readDeploymentFormFields(form, [row], initial)).toEqual({});
  expect(readDeploymentFormFields(form, [], initial)).toEqual({
    connectors: [],
  });
  expect(readDeploymentFormFields(form, [row])).toMatchObject({
    name: initial.name,
    connectors: [connector],
  });
});
