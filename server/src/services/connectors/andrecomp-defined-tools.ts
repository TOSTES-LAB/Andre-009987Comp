import { isGoogleWorkspaceUnifiedSlug } from "@andrecomp/shared";
import {
  googleWorkspaceAndrecompToolTitle,
  googleWorkspaceRestShippedSchemaHashes,
  googleWorkspaceRestToolDefinition,
} from "../google-workspace-rest-dispatch.js";
import type { toolConnections } from "@andrecomp/db";
import { pluginConnectionMethod, pluginConnectionToolDefinition } from "../plugin-connector-runtime.js";
import { shouldQuarantineNewEntries } from "../tool-access/catalog/descriptors.js";

export interface AndrecompDefinedToolDefinition {
  name: string;
  title: string | null;
  description: string | null;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown> | null;
  annotations: Record<string, unknown>;
}

type Connection = { config: Record<string, unknown> };

const ANDRECOMP_DEFINED_TOOL_SOURCES: ReadonlyArray<{
  matches: (connection: Connection) => boolean;
  definition: (toolName: string) => AndrecompDefinedToolDefinition | null;
  shippedSchemaHashes: (toolName: string) => readonly string[];
  authoredTitle: (toolName: string) => string | null;
}> = [
  {
    matches: (connection) => isGoogleWorkspaceUnifiedSlug(typeof connection.config.sourceTemplateKey === "string" ? connection.config.sourceTemplateKey : null),
    definition: googleWorkspaceRestToolDefinition,
    shippedSchemaHashes: googleWorkspaceRestShippedSchemaHashes,
    authoredTitle: googleWorkspaceAndrecompToolTitle,
  },
];

export function andrecompDefinedTool(connection: Connection, toolName: string): AndrecompDefinedToolDefinition | null {
  return ANDRECOMP_DEFINED_TOOL_SOURCES.find((source) => source.matches(connection))?.definition(toolName) ?? null;
}

export function shippedAndrecompSchemaHashes(connection: Connection, toolName: string): readonly string[] {
  return ANDRECOMP_DEFINED_TOOL_SOURCES.find((source) => source.matches(connection))?.shippedSchemaHashes(toolName) ?? [];
}

export function andrecompAuthoredToolTitle(connection: Connection, toolName: string): string | null {
  return ANDRECOMP_DEFINED_TOOL_SOURCES.find((source) => source.matches(connection))?.authoredTitle(toolName) ?? null;
}

export function createConnectionToolDefinitionResolver(
  connection: typeof toolConnections.$inferSelect,
): (toolName: string) => AndrecompDefinedToolDefinition | null {
  const trustedSource = ANDRECOMP_DEFINED_TOOL_SOURCES.find((source) => source.matches(connection)) ?? null;
  const quarantined = shouldQuarantineNewEntries(connection);
  const hasStaticPluginTools = !quarantined && pluginConnectionMethod(connection)?.method.tools?.kind === "static";
  if (!trustedSource && !hasStaticPluginTools) {
    return () => null;
  }
  return (toolName: string) => {
    const trusted = trustedSource?.definition(toolName) ?? null;
    if (trusted) return trusted;
    if (!hasStaticPluginTools) return null;
    return pluginConnectionToolDefinition(connection, toolName);
  };
}

export function currentConnectionToolDefinition(connection: typeof toolConnections.$inferSelect, toolName: string): AndrecompDefinedToolDefinition | null {
  return createConnectionToolDefinitionResolver(connection)(toolName);
}
