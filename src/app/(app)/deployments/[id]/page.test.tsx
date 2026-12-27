import { beforeEach, expect, it, vi } from "vitest";
import { getDeployment } from "@/lib/deployment-store";
import { currentUser } from "@/lib/session";
import { getUseCase } from "@/lib/use-case-store";
import DeploymentDetail from "./page";

vi.mock("@/lib/deployment-store");
vi.mock("@/lib/session");
vi.mock("@/lib/use-case-store");
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("Not found");
  },
  redirect: (path: string) => {
    throw new Error(`Redirect: ${path}`);
  },
}));

const id = "7269676f-7572-4000-8000-000000000201";
const params = Promise.resolve({ id });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(currentUser).mockResolvedValue({
    id,
    name: "Owner",
    email: "owner@example.com",
  });
});

it("redirects a legacy delivery URL to its use case", async () => {
  vi.mocked(getUseCase).mockResolvedValue({ id } as NonNullable<
    Awaited<ReturnType<typeof getUseCase>>
  >);
  await expect(DeploymentDetail({ params })).rejects.toThrow(
    `Redirect: /use-cases/${id}`,
  );
  expect(getDeployment).toHaveBeenCalledWith(id);
});

it("returns not found when neither record exists", async () => {
  await expect(DeploymentDetail({ params })).rejects.toThrow("Not found");
  expect(getUseCase).toHaveBeenCalledWith(id);
});
