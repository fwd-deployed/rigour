import type { Transport } from "../integration-adapter";

const states = ["unstarted", "started", "completed", "canceled"].map(
  (type, position) => ({ id: `mock-state-${type}`, type, position }),
);

/** Answers like Linear's GraphQL API without leaving the process. */
export const mockLinear: Transport = (url) => ({
  token: "lin_api_mock",
  fetch: async (_endpoint, init) => {
    const { query, variables } = JSON.parse(String(init?.body));
    if (query.startsWith("mutation")) {
      console.info(
        `[mock linear] issueUpdate ${variables.id} -> ${variables.stateId}`,
      );
      return Response.json({ data: { issueUpdate: { success: true } } });
    }
    return Response.json({
      data: {
        issue: {
          id: variables.id,
          url,
          state: { type: "triage" },
          team: { states: { nodes: states } },
        },
      },
    });
  },
});

/** Answers like GitHub's REST issue comments API without leaving the process. */
export const mockGitHub: Transport = () => ({
  token: "ghp_mock",
  fetch: async (endpoint, init) => {
    console.info(
      `[mock github] POST ${new URL(String(endpoint)).pathname} ${init?.body}`,
    );
    return Response.json({ id: 1 }, { status: 201 });
  },
});
