export interface AndrecompMcpConfig {
  apiUrl: string;
  apiKey: string;
  companyId: string | null;
  agentId: string | null;
  runId: string | null;
  enableInteractiveDecisionViews?: boolean;
}

function parseBoolEnv(value: string | undefined): boolean {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

function nonEmpty(value: string | undefined): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

export function normalizeApiUrl(apiUrl: string): string {
  const trimmed = stripTrailingSlash(apiUrl.trim());
  return trimmed.endsWith("/api") ? trimmed : `${trimmed}/api`;
}

export function readConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AndrecompMcpConfig {
  const apiUrl = nonEmpty(env.ANDRECOMP_API_URL);
  if (!apiUrl) {
    throw new Error("Missing ANDRECOMP_API_URL");
  }
  const apiKey = nonEmpty(env.ANDRECOMP_API_KEY);
  if (!apiKey) {
    throw new Error("Missing ANDRECOMP_API_KEY");
  }

  return {
    apiUrl: normalizeApiUrl(apiUrl),
    apiKey,
    companyId: nonEmpty(env.ANDRECOMP_COMPANY_ID),
    agentId: nonEmpty(env.ANDRECOMP_AGENT_ID),
    runId: nonEmpty(env.ANDRECOMP_RUN_ID),
    enableInteractiveDecisionViews: parseBoolEnv(env.ANDRECOMP_ENABLE_INTERACTIVE_DECISION_VIEWS),
  };
}
