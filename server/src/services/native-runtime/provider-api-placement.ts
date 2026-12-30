import {
  isAwsAgentCoreRuntimeAgentConfig,
  isProviderApiPlacementAgent,
  isProviderApiRunnerProvider,
  type ProviderApiRunnerProvider,
} from "@andrecomp/shared";
import { parseObject } from "../../adapters/utils.js";
import { unprocessable } from "../../errors.js";
import { isExecutionForcedToKubernetes, type ExecutionPolicy } from "../execution-allowlist.js";
import { parseNativeExecutionInput } from "../../vendor/andrecomp-runner/index.js";
import {
  resolveAndrecompRunnerNativeProviderInput,
  resolveAndrecompRunnerProviderProfile,
} from "./provider-profile.js";

export type ProviderApiProvider = ProviderApiRunnerProvider;

export interface ProviderApiPlacement {
  kind: "provider_api";
  provider: ProviderApiProvider;
  controller: "andrecomp";
}

const PROVIDER_API_BACKENDS: Record<ProviderApiProvider, string> = {
  cursor_cloud: "cursor_cloud_api",
  azure_foundry: "azure_foundry_agent_api",
  aws_agentcore: "aws_agentcore_runtime_api",
};

const isProviderApiProvider = isProviderApiRunnerProvider;

export function managedCursorApiDefaultEnabled(experimental: {
  enableManagedSandboxOnly?: boolean; enableNativeRunner?: boolean;
} | null | undefined): boolean {
  return experimental?.enableManagedSandboxOnly === true;
}

export function assertProviderApiPlacementPolicy(
  policy: ExecutionPolicy,
  provider: ProviderApiProvider = "cursor_cloud",
): void {
  if (isExecutionForcedToKubernetes(policy)) {
    const label =
      provider === "azure_foundry"
        ? "Microsoft Foundry API"
        : provider === "aws_agentcore"
          ? "AWS AgentCore Runtime API"
          : "Cursor Cloud API";
    throw unprocessable(`${label} execution is unavailable under the Kubernetes-only policy.`, {
      code: "provider_api_kubernetes_execution_unsupported",
    });
  }
}

/** Held setup may be incomplete. This only skips unused Computer preparation;
 * active hire and verification must still derive a fully validated placement. */
export function isProviderApiSetupDraft(agent: { adapterType?: string; adapterConfig?: unknown }): boolean {
  return isProviderApiPlacementAgent(agent);
}

/** Placement is server-owned. A provider's API client is not an agent Computer. */
export function resolveProviderApiPlacement(input: {
  agent: { adapterType: string; adapterConfig: unknown };
  run?: { runtimeMode: string | null; runnerProfileJson: unknown; driverKind?: string | null };
}): ProviderApiPlacement | null {
  const profile = parseObject(input.run?.runnerProfileJson);
  const persisted = input.run?.runtimeMode === "native" && profile.nativeExecutionInput !== undefined
    ? parseNativeExecutionInput(profile.nativeExecutionInput) : null;
  const persistedIsProviderApi =
    persisted !== null &&
    isProviderApiProvider(persisted.provider.kind) &&
    (persisted.provider.kind !== "aws_agentcore" ||
      "awsAgentCoreRuntimeProfile" in persisted.provider);
  if (persisted && persistedIsProviderApi && isProviderApiProvider(persisted.provider.kind)) {
    const expectedBackend = PROVIDER_API_BACKENDS[persisted.provider.kind];
    if ((profile.backend != null && profile.backend !== expectedBackend)
      || (input.run?.driverKind != null && input.run.driverKind !== expectedBackend)) {
      throw new Error("provider_api_placement_binding_mismatch");
    }
  }
  const saved = profile.executionPlacement;
  const savedRecord = parseObject(saved);
  if (saved !== undefined && (Object.keys(savedRecord).sort().join(",") !== "controller,kind,provider"
      || savedRecord.kind !== "provider_api" || !isProviderApiProvider(savedRecord.provider) || savedRecord.controller !== "andrecomp"
      || !persistedIsProviderApi
      || persisted?.provider.kind !== savedRecord.provider
      || profile.backend !== PROVIDER_API_BACKENDS[savedRecord.provider])) {
    throw new Error("provider_api_placement_binding_mismatch");
  }
  if (persisted) {
    return persistedIsProviderApi && isProviderApiProvider(persisted.provider.kind)
      ? { kind: "provider_api", provider: persisted.provider.kind, controller: "andrecomp" }
      : null;
  }
  const config = parseObject(input.agent.adapterConfig);
  if (input.agent.adapterType !== "andrecomp_runner" || !isProviderApiProvider(config.provider)) return null;
  if (config.provider === "aws_agentcore" && !isAwsAgentCoreRuntimeAgentConfig(config)) {
    return null;
  }
  // Validate the provider's complete launch contract before granting placement.
  if (config.provider === "cursor_cloud") {
    resolveAndrecompRunnerNativeProviderInput({ backend: "cursor_cloud_api", adapterConfig: config });
    return { kind: "provider_api", provider: "cursor_cloud", controller: "andrecomp" };
  }
  const resolvedProfile = resolveAndrecompRunnerProviderProfile(config);
  if (resolvedProfile.provider === "aws_agentcore") {
    if (resolvedProfile.backend !== "aws_agentcore_runtime_api") return null;
    return { kind: "provider_api", provider: "aws_agentcore", controller: "andrecomp" };
  }
  return { kind: "provider_api", provider: "azure_foundry", controller: "andrecomp" };
}
