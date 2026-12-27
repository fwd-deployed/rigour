// Connects an MCP client that speaks stdio to a Rigour workspace over HTTP.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

// stdout carries the protocol, so messages for people go to stderr.
function fail(message) {
  console.error(message);
  process.exit(1);
}

const token = process.env.RIGOUR_MCP_TOKEN;
if (!token)
  fail("Set RIGOUR_MCP_TOKEN to a token from Integrations in Rigour.");
const url = URL.parse(
  "/api/mcp",
  process.env.RIGOUR_URL || "http://localhost:3000",
);
const local = ["localhost", "127.0.0.1", "[::1]"].includes(url?.hostname);
if (url?.protocol !== "https:" && !(local && url.protocol === "http:"))
  fail("RIGOUR_URL must use https, except on this computer.");

const client = new Client({ name: "rigour-stdio", version: "0.1.0" });
try {
  await client.connect(
    new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
} catch (cause) {
  fail(`Could not connect to ${url.origin}: ${cause.message}`);
}

const server = new Server(
  { name: "rigour", version: "0.1.0" },
  {
    capabilities: { tools: {} },
    instructions: client.getInstructions(),
  },
);
server.setRequestHandler(ListToolsRequestSchema, ({ params }) =>
  client.listTools(params),
);
server.setRequestHandler(CallToolRequestSchema, ({ params }) =>
  client.callTool(params),
);
await server.connect(new StdioServerTransport());
