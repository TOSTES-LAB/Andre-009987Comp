import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { AndrecompApiClient } from "./client.js";
import { readConfigFromEnv, type AndrecompMcpConfig } from "./config.js";
import { createToolDefinitions, type CreateToolDefinitionsOptions } from "./tools.js";

export const DEFAULT_HEALTH_CHECK_TIMEOUT_MS = 2_000;

export async function resolveEnableInteractiveDecisionViews(
  client: AndrecompApiClient,
  options: { timeoutMs?: number } = {},
): Promise<boolean> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_HEALTH_CHECK_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const health = await client.requestJson<{
      features?: { interactiveDecisionViewsEnabled?: unknown };
    }>("GET", "/health", { signal: controller.signal });
    return health?.features?.interactiveDecisionViewsEnabled === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function createAndrecompMcpServer(
  config: AndrecompMcpConfig = readConfigFromEnv(),
  options: CreateToolDefinitionsOptions = {},
) {
  const server = new McpServer({
    name: "andrecomp",
    version: "0.1.0",
  });

  const client = new AndrecompApiClient(config);
  const tools = createToolDefinitions(client, {
    enableInteractiveDecisionViews: options.enableInteractiveDecisionViews === true,
  });
  for (const tool of tools) {
    server.tool(tool.name, tool.description, tool.schema.shape, tool.execute);
  }

  return {
    server,
    tools,
    client,
  };
}

export async function runServer(config: AndrecompMcpConfig = readConfigFromEnv()) {
  const client = new AndrecompApiClient(config);
  const enableInteractiveDecisionViews = await resolveEnableInteractiveDecisionViews(client);
  const { server } = createAndrecompMcpServer(config, { enableInteractiveDecisionViews });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
