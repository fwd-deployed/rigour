# MCP server

Rigour is a [Model Context Protocol](https://modelcontextprotocol.io) server, so Cursor, Claude Code, Devin, and other MCP clients can read your accounts and record work while you build for them.

## Tools

| Tool                      | Arguments                                                                          | What it does                                                                                 |
| ------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `get_account_context`     | `account`                                                                          | Profile, environment notes, use cases with open asks, deployments, contacts, recent activity |
| `get_deployment_topology` | `account`, `environment?`                                                          | Cloud, region, networking, connectors, security and compliance notes, and hosted use cases   |
| `search_context`          | `query`, `account?`                                                                | Matching records and indexed Slack, meeting, and document text, with Rigour paths to each    |
| `create_ask`              | `account`, `title`, `useCase?`, `description?`, `kind?`, `waitingOn?`, `priority?` | Creates an open ask; defaults are Delivery Task, waiting on FDE, P2                          |
| `log_milestone`           | `account`, `summary`, `useCase?`, `occurredAt?`                                    | Adds a Milestone to the account timeline, authored by the token's owner                      |

`account` takes a name, domain, or ID, and `useCase` a title or ID. When a reference matches nothing, or more than one record, the error lists the choices. Archived accounts are not available.

Search checks current CRM records, including up to 200 open asks and 30 activities in scope, and returns up to eight matches from [indexed context](self-hosting.md#docs-and-repo-context). It reads deployment topology from live records rather than from its indexed copy. Indexed matches by meaning use the configured embeddings provider.

If an admin enables [Index approved call summaries](web-call-closeouts.md#search-approved-summaries), closeout summaries approved from then on can appear as indexed results with `source: "meeting"` and a link to the account timeline. Raw transcripts are not indexed. Without the setting, approved summaries are still saved as timeline activities and can match as CRM records.

The three tools that only read need the `read` scope; `create_ask` and `log_milestone` need `write`. A token without the scope gets a tool error and nothing is recorded.

`create_ask` and `log_milestone` write immediately. Rigour has no approval step of its own for them, so keep your client's tool approval on. The other three tools are marked read-only.

## Create a token

As a workspace admin or owner, open **Integrations** (`/integrations`), and under **Coding agents (MCP)** name the token and select **Create token**. It is shown once. It acts as you and can read every active account in the workspace, so give each client its own and revoke the ones you no longer use. Rigour stores only a hash.

- **Access:** **Read and write** (the default) or **Read only**.
- **Expires:** **Never** (the default), or after 30 days, 90 days, or a year.
- **Workspace:** a token belongs to the workspace it was created in and sees nothing outside it, even where another workspace has an account with the same name. Self-hosted installations serve their default workspace only.

A missing, revoked, or expired token returns HTTP 401, as does a token whose owner is no longer a member of its workspace. Tokens created before scopes existed keep read and write access and do not expire.

`POST /api/settings/tokens` takes `name`, and optionally `scopes` (`["read"]` or `["read", "write"]`) and `expiresInDays` (1 to 3650, or `null` for never).

Keep tokens out of files you commit.

## Connect over HTTP

The endpoint is `https://<your-workspace>/api/mcp` (locally `http://localhost:3000/api/mcp`), using the Streamable HTTP transport with the header `Authorization: Bearer <token>`. It is stateless and answers `POST` only.

Claude Code:

```sh
claude mcp add --transport http rigour http://localhost:3000/api/mcp \
  --header "Authorization: Bearer $RIGOUR_MCP_TOKEN"
```

Cursor, in `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "rigour": {
      "url": "http://localhost:3000/api/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

Devin: add a custom MCP server with the HTTP transport, the same URL, and the same header. Devin runs in the cloud, so it needs a workspace it can reach, not `localhost`.

## Connect over stdio

For a client that only starts local processes, [`mcp/stdio.mjs`](../mcp/stdio.mjs) forwards stdio to the HTTP endpoint. It needs Node.js 24 and a checkout of this repository with `npm ci` run, but no database access.

| Variable           | Value                                                                                   |
| ------------------ | --------------------------------------------------------------------------------------- |
| `RIGOUR_MCP_TOKEN` | Required                                                                                |
| `RIGOUR_URL`       | Your workspace; defaults to `http://localhost:3000`. HTTPS is required except localhost |

```json
{
  "mcpServers": {
    "rigour": {
      "command": "node",
      "args": ["/path/to/rigour/mcp/stdio.mjs"],
      "env": {
        "RIGOUR_URL": "http://localhost:3000",
        "RIGOUR_MCP_TOKEN": "<token>"
      }
    }
  }
}
```

## Customer text

Results include text that customers wrote, such as Slack messages and documents. The server tells clients to treat it as data, but a model can still be misled by it. Review what an agent proposes to do after reading it, especially if the same agent can run code or reach the network.
