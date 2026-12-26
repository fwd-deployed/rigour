import { expect, it } from "vitest";
import { disambiguateOptions } from "./quick-add-options";

it("keeps empty lists and unique labels unchanged", () => {
  expect(disambiguateOptions([])).toEqual([]);
  const options = [{ id: "abc", label: "Northstar" }];
  expect(disambiguateOptions(options)).toEqual(options);
});

it("distinguishes duplicate names even with the same UUID prefix", () => {
  const options = [
    { id: "7269676f-7572-4000-8000-000000000101", label: "Northstar" },
    { id: "7269676f-7572-4000-8000-000000000102", label: "Northstar" },
  ];
  expect(disambiguateOptions(options)).toEqual([
    { ...options[0], label: "Northstar (00000101)" },
    { ...options[1], label: "Northstar (00000102)" },
  ]);
});

it("uses the full IDs when the short suffixes collide", () => {
  const options = [
    { id: "00000001-7572-4000-8000-000000000101", label: "Rollout" },
    { id: "00000002-7572-4000-8000-000000000101", label: "Rollout" },
  ];
  expect(disambiguateOptions(options)).toEqual(
    options.map(({ id, label }) => ({ id, label: `${label} (${id})` })),
  );
});
