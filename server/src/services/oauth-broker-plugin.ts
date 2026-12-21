import { and, asc, eq } from "drizzle-orm";
import { pluginCompanySettings, pluginConfig, plugins, type Db } from "@andrecomp/db";
import {
  JsonRpcCallError,
  PLUGIN_RPC_ERROR_CODES,
  type OAuthBrokerClaimCredentialsResult,
  type OAuthBrokerCredentialsPayload,
  type OAuthBrokerStartAuthorizationResult,
  type OAuthBrokerStartMcpOAuthRelaySessionResult,
} from "@andrecomp/plugin-sdk";
import { type ManagedConfigEnv } from "./managed-config.js";
import { managedPluginEnabledCompanies } from "./managed-plugin-worker-env.js";
import {
  isSafeRecord,
  mapWorkerRpcError,
  normalizeCredentialsPayload,
  normalizeMcpRelayCallbackPayload,
  normalizeMcpRelaySessionResult,
  normalizeStartAuthorizationResult,
  normalizeStatusResult,
  type NormalizedBrokerStatus,
} from "./oauth-broker-plugin-validation.js";
import {
  ANDRECOMP_CLOUD_GRANT_REVOCATION_OUTCOMES,
  AndrecompCloudConnectorError,
  createAndrecompCloudConnector,
  andrecompCloudConnectorCapabilitiesFromEnv,
  andrecompCloudConnectorConfigFromEnv,
  andrecompCloudMcpOAuthRelayFromEnv,
  type AndrecompCloudConnector,
  type AndrecompCloudConnectorProfileId,
  type AndrecompCloudGrantRevocationOutcome,
  type SealedConnectorCredentials,
} from "./andrecomp-cloud-connector.js";
import type {
  AndrecompCloudMcpOAuthRelayClient,
  AndrecompCloudMcpOAuthRelayConfig,
  AndrecompCloudMcpOAuthRelaySession,
  SealedMcpOAuthRelayCallback,
} from "./andrecomp-cloud-mcp-oauth-relay.js";
import type { PluginWorkerManager } from "./plugin-worker-manager.js";
import { getRegisteredPluginWorkerManager } from "./plugin-worker-registry.js";

const DEFAULT_BROKER_RPC_TIMEOUT_MS = 15_000;
const STATUS_RPC_TIMEOUT_MS = 10_000;

export const LEGACY_OAUTH_BROKER_ID = "legacy";
export const PLUGIN_OAUTH_BROKER_ID_PREFIX = "plugin:";

export function pluginOAuthBrokerId(pluginKey: string): string {
  return `${PLUGIN_OAUTH_BROKER_ID_PREFIX}${pluginKey}`;
}

export function isPluginOAuthBrokerId(brokerId: string | null | undefined): boolean {
  return typeof brokerId === "string" && brokerId.startsWith(PLUGIN_OAUTH_BROKER_ID_PREFIX);
}

export function parsePinnedOAuthBrokerId(
  brokerId: string,
): { kind: "legacy" } | { kind: "plugin"; pluginKey: string } | null {
  if (brokerId === LEGACY_OAUTH_BROKER_ID) return { kind: "legacy" };
  if (brokerId.startsWith(PLUGIN_OAUTH_BROKER_ID_PREFIX)) {
    const pluginKey = brokerId.slice(PLUGIN_OAUTH_BROKER_ID_PREFIX.length);
    if (pluginKey.length > 0) return { kind: "plugin", pluginKey };
  }
  return null;
}

function isAuthorizedByManagedConfig(
  pluginKey: string,
  companyId: string | undefined,
  env: ManagedConfigEnv,
): boolean {
  if (!companyId) return false;
  try {
    return managedPluginEnabledCompanies(pluginKey, env).includes(companyId);
  } catch {
    return false;
  }
}

export interface ResolveOAuthBrokerOptions {
  companyId?: string;
  /**
   * When set, pins resolution to the exact broker that created the saved OAuth
   * state or grant (`"legacy"` or `"plugin:<pluginKey>"`). Fails closed with
   * `CONNECTOR_UNAVAILABLE` instead of silently switching brokers if the pinned
   * worker is stopped or unavailable.
   */
  pinnedBrokerId?: string | null;
  pluginWorkerManager?: PluginWorkerManager;
  legacyConnector?: AndrecompCloudConnector | null;
  /**
   * Lazy loader for the legacy HTTP connector. Invoked only when no OAuth
   * broker plugin is selected, when pinned to `"legacy"`, or when a non-OAuth
   * legacy method is called on a plugin adapter, so broken/incomplete legacy
   * env settings never block a healthy plugin.
   */
  getLegacyConnector?: () => AndrecompCloudConnector | null;
  /** When true, do not fall back to reading env vars for legacy connector. */
  skipEnvLegacyFallback?: boolean;
  env?: ManagedConfigEnv;
  now?: () => number;
}

interface AuthorizedBrokerPlugin {
  id: string;
  pluginKey: string;
  initialStatus: NormalizedBrokerStatus | null;
}

async function isPluginAuthorizedForCompany(
  db: Db,
  plugin: {
    id: string;
    pluginKey: string;
    manifestJson: { capabilities?: unknown } | null;
  },
  companyId: string | undefined,
  env: ManagedConfigEnv,
): Promise<boolean> {
  const capabilities = plugin.manifestJson?.capabilities;
  if (!Array.isArray(capabilities) || !capabilities.includes("oauth.broker.provide")) return false;
  if (!companyId) return false;

  const [companySetting] = await db
    .select({ enabled: pluginCompanySettings.enabled })
    .from(pluginCompanySettings)
    .where(
      and(
        eq(pluginCompanySettings.pluginId, plugin.id),
        eq(pluginCompanySettings.companyId, companyId),
      ),
    )
    .limit(1);
  if (companySetting && companySetting.enabled === false) {
    return false;
  }

  if (isAuthorizedByManagedConfig(plugin.pluginKey, companyId, env)) return true;
  const [configRow] = await db
    .select({ id: pluginConfig.id })
    .from(pluginConfig)
    .where(and(eq(pluginConfig.pluginId, plugin.id), eq(pluginConfig.companyId, companyId)))
    .limit(1);
  return Boolean(configRow);
}

function workerSupportsBrokerStatus(workerManager: PluginWorkerManager, pluginId: string): boolean {
  const handle = workerManager.getWorker(pluginId);
  return !(
    handle
    && Array.isArray(handle.supportedMethods)
    && handle.supportedMethods.length > 0
    && !handle.supportedMethods.includes("getOAuthBrokerStatus")
  );
}

async function findAuthorizedOAuthBrokerPlugin(
  db: Db,
  workerManager: PluginWorkerManager,
  companyId: string | undefined,
  env: ManagedConfigEnv,
): Promise<AuthorizedBrokerPlugin | null> {
  const readyPlugins = await db
    .select({
      id: plugins.id,
      pluginKey: plugins.pluginKey,
      manifestJson: plugins.manifestJson,
    })
    .from(plugins)
    .where(eq(plugins.status, "ready"))
    .orderBy(asc(plugins.installOrder), asc(plugins.installedAt), asc(plugins.id));

  for (const plugin of readyPlugins) {
    if (!(await isPluginAuthorizedForCompany(db, plugin, companyId, env))) continue;

    if (!workerManager.isRunning(plugin.id)) {
      // Do not silently skip a stopped/restarting authorized broker plugin and
      // switch callers to another plugin or the legacy connector.
      return { id: plugin.id, pluginKey: plugin.pluginKey, initialStatus: null };
    }
    if (!workerSupportsBrokerStatus(workerManager, plugin.id)) continue;

    // Probe broker status so a bundled plugin that has not yet been provisioned
    // with worker env credentials falls back cleanly to the legacy connector.
    try {
      const rawStatus = await workerManager.call(
        plugin.id,
        "getOAuthBrokerStatus",
        companyId ? { companyId } : {},
        STATUS_RPC_TIMEOUT_MS,
      );
      const status = normalizeStatusResult(rawStatus);
      if (!status.configured) continue;
      return { id: plugin.id, pluginKey: plugin.pluginKey, initialStatus: status };
    } catch (error) {
      if (error instanceof JsonRpcCallError && error.code === PLUGIN_RPC_ERROR_CODES.METHOD_NOT_IMPLEMENTED) {
        continue;
      }
      // Configured/authorized plugin failed transiently at runtime; surface its
      // availability through the adapter rather than silently switching brokers.
      return { id: plugin.id, pluginKey: plugin.pluginKey, initialStatus: null };
    }
  }

  return null;
}

async function resolvePinnedPluginBroker(
  db: Db,
  workerManager: PluginWorkerManager | undefined,
  pluginKey: string,
  companyId: string | undefined,
  env: ManagedConfigEnv,
): Promise<AuthorizedBrokerPlugin> {
  if (!workerManager) {
    throw new AndrecompCloudConnectorError(
      `Pinned OAuth broker plugin "${pluginKey}" is unavailable`,
      "CONNECTOR_UNAVAILABLE",
    );
  }
  const readyPlugins = await db
    .select({
      id: plugins.id,
      pluginKey: plugins.pluginKey,
      manifestJson: plugins.manifestJson,
    })
    .from(plugins)
    .where(eq(plugins.status, "ready"))
    .orderBy(asc(plugins.installOrder), asc(plugins.installedAt), asc(plugins.id));

  const plugin = readyPlugins.find((candidate) => candidate.pluginKey === pluginKey);
  if (!plugin || !(await isPluginAuthorizedForCompany(db, plugin, companyId, env))) {
    throw new AndrecompCloudConnectorError(
      `Pinned OAuth broker plugin "${pluginKey}" is unavailable`,
      "CONNECTOR_UNAVAILABLE",
    );
  }
  if (!workerManager.isRunning(plugin.id) || !workerSupportsBrokerStatus(workerManager, plugin.id)) {
    throw new AndrecompCloudConnectorError(
      `Pinned OAuth broker plugin "${pluginKey}" is unavailable`,
      "CONNECTOR_UNAVAILABLE",
    );
  }
  try {
    const rawStatus = await workerManager.call(
      plugin.id,
      "getOAuthBrokerStatus",
      companyId ? { companyId } : {},
      STATUS_RPC_TIMEOUT_MS,
    );
    const status = normalizeStatusResult(rawStatus);
    if (!status.configured) {
      throw new AndrecompCloudConnectorError(
        `Pinned OAuth broker plugin "${pluginKey}" is not configured`,
        "CONNECTOR_UNAVAILABLE",
      );
    }
    return { id: plugin.id, pluginKey: plugin.pluginKey, initialStatus: status };
  } catch (error) {
    if (error instanceof AndrecompCloudConnectorError) throw error;
    if (error instanceof JsonRpcCallError && error.code === PLUGIN_RPC_ERROR_CODES.METHOD_NOT_IMPLEMENTED) {
      throw new AndrecompCloudConnectorError(
        `Pinned OAuth broker plugin "${pluginKey}" is unavailable`,
        "CONNECTOR_UNAVAILABLE",
      );
    }
    return { id: plugin.id, pluginKey: plugin.pluginKey, initialStatus: null };
  }
}

function createPluginOAuthBrokerAdapter(input: {
  pluginId: string;
  pluginKey: string;
  companyId?: string;
  workerManager: PluginWorkerManager;
  initialStatus: NormalizedBrokerStatus | null;
  getLegacyConnector: () => AndrecompCloudConnector | null;
  explicitLegacyConnector?: AndrecompCloudConnector | null;
}): AndrecompCloudConnector {
  const { pluginId, pluginKey, companyId, workerManager, getLegacyConnector, explicitLegacyConnector } = input;
  let lastStatus: NormalizedBrokerStatus | null = input.initialStatus;

  async function callWorker<M extends Parameters<PluginWorkerManager["call"]>[1]>(
    method: M,
    params: Parameters<PluginWorkerManager["call"]>[2],
    timeoutMs: number,
  ): Promise<unknown> {
    if (!workerManager.isRunning(pluginId)) {
      throw new AndrecompCloudConnectorError("OAuth broker plugin is unavailable", "CONNECTOR_UNAVAILABLE");
    }
    return workerManager.call(pluginId, method, params, timeoutMs);
  }

  async function readLiveStatus(targetCompanyId?: string): Promise<NormalizedBrokerStatus> {
    try {
      const raw = await callWorker(
        "getOAuthBrokerStatus",
        (targetCompanyId ?? companyId) ? { companyId: targetCompanyId ?? companyId } : {},
        STATUS_RPC_TIMEOUT_MS,
      );
      const normalized = normalizeStatusResult(raw);
      lastStatus = normalized;
      return normalized;
    } catch (error) {
      throw mapWorkerRpcError(error);
    }
  }

  async function requireStatusLoaded(): Promise<NormalizedBrokerStatus> {
    const status = lastStatus ?? (await readLiveStatus());
    if (!status.configured) {
      throw new AndrecompCloudConnectorError("OAuth broker plugin is not configured", "CONNECTOR_UNAVAILABLE");
    }
    return status;
  }

  function getSafeLegacyConnector(): AndrecompCloudConnector | null {
    try {
      return getLegacyConnector();
    } catch {
      return null;
    }
  }

  function requireLegacy(methodName: string): AndrecompCloudConnector {
    const legacy = getSafeLegacyConnector();
    if (!legacy) {
      throw new AndrecompCloudConnectorError(
        `Andrecomp Cloud connector operation "${methodName}" is not configured`,
        "CONNECTOR_UNAVAILABLE",
      );
    }
    return legacy;
  }

  const mcpOAuthRelay: AndrecompCloudMcpOAuthRelayClient = {
    async getConfig(): Promise<AndrecompCloudMcpOAuthRelayConfig | null> {
      try {
        return (await readLiveStatus()).mcpOAuthRelay;
      } catch {
        return lastStatus?.mcpOAuthRelay ?? null;
      }
    },
    async startSession(values): Promise<AndrecompCloudMcpOAuthRelaySession> {
      try {
        const status = await requireStatusLoaded();
        const raw = (await callWorker(
          "startMcpOAuthRelaySession",
          {
            subject: values.subject,
            companyId: values.companyId,
            returnUri: values.returnUri,
            returnState: values.returnState,
          },
          DEFAULT_BROKER_RPC_TIMEOUT_MS,
        )) as OAuthBrokerStartMcpOAuthRelaySessionResult;
        return normalizeMcpRelaySessionResult(raw, {
          brokerOrigin: status.brokerOrigin,
          expectedCallbackUrl: status.mcpOAuthRelay?.callbackUrl ?? null,
        });
      } catch (error) {
        throw mapWorkerRpcError(error);
      }
    },
    async claim(values): Promise<SealedMcpOAuthRelayCallback> {
      try {
        const status = await requireStatusLoaded();
        const raw = (await callWorker(
          "claimBrokerCredentials",
          {
            subject: values.subject,
            companyId: values.companyId,
            profile: "mcp.oauth_relay",
            claimId: values.claimId,
            redemptionId: values.redemptionId,
          },
          DEFAULT_BROKER_RPC_TIMEOUT_MS,
        )) as OAuthBrokerClaimCredentialsResult;
        return normalizeMcpRelayCallbackPayload(raw, {
          subject: values.subject,
          companyId: values.companyId,
          brokerOrigin: status.brokerOrigin,
          expectedCallbackUrl: status.mcpOAuthRelay?.callbackUrl ?? null,
          instanceIdentity: status.instanceIdentity,
        });
      } catch (error) {
        throw mapWorkerRpcError(error);
      }
    },
  };

  return {
    brokerId: pluginOAuthBrokerId(pluginKey),
    ...(lastStatus?.instanceIdentity
      ? { instanceIdentity: () => lastStatus!.instanceIdentity! }
      : explicitLegacyConnector?.instanceIdentity
        ? { instanceIdentity: () => explicitLegacyConnector.instanceIdentity!() }
        : {}),
    async readCapabilities(): Promise<{ profiles: AndrecompCloudConnectorProfileId[]; confirmed: boolean }> {
      try {
        const status = await readLiveStatus();
        const confirmed = status.configured && status.status === "active" && !status.transientFailure && status.confirmed;
        return { profiles: status.capabilities, confirmed };
      } catch {
        return { profiles: lastStatus?.capabilities ?? [], confirmed: false };
      }
    },
    async getCapabilities(): Promise<AndrecompCloudConnectorProfileId[]> {
      try {
        return (await readLiveStatus()).capabilities;
      } catch {
        return lastStatus?.capabilities ?? [];
      }
    },
    async getInstanceStatus(): Promise<"active" | "suspended" | "removed"> {
      const status = await readLiveStatus();
      if (status.status === "active" || status.status === "suspended" || status.status === "removed") {
        return status.status;
      }
      throw new AndrecompCloudConnectorError("OAuth broker is unavailable", "CONNECTOR_UNAVAILABLE");
    },
    async getConfirmedInstanceStatus(): Promise<"active" | "suspended" | "removed" | "unknown_instance"> {
      const status = await readLiveStatus();
      if (status.status === "removed" && !status.confirmed) return "unknown_instance";
      if (status.status === "active" || status.status === "suspended" || status.status === "removed") {
        return status.status;
      }
      throw new AndrecompCloudConnectorError("OAuth broker is unavailable", "CONNECTOR_UNAVAILABLE");
    },
    async getSlackManagerAppId(): Promise<string | null> {
      try {
        const status = await readLiveStatus();
        return status.status === "active" && status.capabilities.includes("slack.manager")
          ? status.slackManagerAppId
          : null;
      } catch {
        return null;
      }
    },
    mcpOAuthRelay,
    async startAuthorization(values) {
      const profile = values.profile ?? "gmail.draft";
      try {
        const status = await requireStatusLoaded();
        if (!status.capabilities.includes(profile)) {
          throw new AndrecompCloudConnectorError(
            `OAuth broker plugin does not advertise profile "${profile}"`,
            "CONNECTOR_REQUEST_FAILED",
            403,
            undefined,
            "PROFILE_NOT_AVAILABLE",
          );
        }
        const raw = (await callWorker(
          "startBrokerAuthorization",
          {
            subject: values.subject,
            companyId: values.companyId,
            profile,
            ...(values.scopes ? { scopes: values.scopes } : {}),
            returnUri: values.returnUri,
            returnState: values.returnState,
          },
          DEFAULT_BROKER_RPC_TIMEOUT_MS,
        )) as OAuthBrokerStartAuthorizationResult;
        return normalizeStartAuthorizationResult(raw, profile, {
          brokerOrigin: status.brokerOrigin,
          brokerBaseUrl: status.brokerBaseUrl,
        });
      } catch (error) {
        throw mapWorkerRpcError(error);
      }
    },
    async claim(values): Promise<SealedConnectorCredentials> {
      const profile = values.profile ?? "gmail.draft";
      try {
        const status = await requireStatusLoaded();
        const raw = (await callWorker(
          "claimBrokerCredentials",
          {
            subject: values.subject,
            companyId: values.companyId,
            profile,
            ...(values.scopes ? { scopes: values.scopes } : {}),
            claimId: values.claimId,
            redemptionId: values.redemptionId,
          },
          DEFAULT_BROKER_RPC_TIMEOUT_MS,
        )) as OAuthBrokerClaimCredentialsResult;
        return normalizeCredentialsPayload(raw, {
          subject: values.subject,
          companyId: values.companyId,
          profile,
          instanceIdentity: status.instanceIdentity,
        });
      } catch (error) {
        throw mapWorkerRpcError(error);
      }
    },
    async refresh(values): Promise<SealedConnectorCredentials> {
      const profile = values.profile ?? "gmail.draft";
      try {
        const status = await requireStatusLoaded();
        const raw = (await callWorker(
          "refreshBrokerCredentials",
          {
            subject: values.subject,
            companyId: values.companyId,
            profile,
            refreshToken: values.refreshToken,
          },
          DEFAULT_BROKER_RPC_TIMEOUT_MS,
        )) as OAuthBrokerCredentialsPayload;
        return normalizeCredentialsPayload(raw, {
          subject: values.subject,
          companyId: values.companyId,
          profile,
          instanceIdentity: status.instanceIdentity,
        });
      } catch (error) {
        throw mapWorkerRpcError(error);
      }
    },
    async revoke(values): Promise<{ outcome?: AndrecompCloudGrantRevocationOutcome }> {
      const profile = values.profile ?? "gmail.draft";
      const rpcTimeoutMs = values.timeoutMs !== undefined && values.timeoutMs > 0
        ? Math.max(values.timeoutMs + 1_000, 1_000)
        : DEFAULT_BROKER_RPC_TIMEOUT_MS;
      try {
        const raw = await callWorker(
          "revokeBrokerToken",
          {
            subject: values.subject,
            companyId: values.companyId,
            profile,
            token: values.token,
            ...(values.timeoutMs !== undefined ? { timeoutMs: values.timeoutMs } : {}),
          },
          rpcTimeoutMs,
        );
        const outcome = isSafeRecord(raw) ? raw.outcome : undefined;
        return typeof outcome === "string"
          && (ANDRECOMP_CLOUD_GRANT_REVOCATION_OUTCOMES as readonly string[]).includes(outcome)
          ? { outcome: outcome as AndrecompCloudGrantRevocationOutcome }
          : {};
      } catch (error) {
        throw mapWorkerRpcError(error);
      }
    },
    // Non-OAuth methods delegate to the legacy connector until Streams D3/D4 migrate them.
    syncMcpClientMirror: (serialized) => requireLegacy("syncMcpClientMirror").syncMcpClientMirror(serialized),
    syncMcpRevocationIndex: (values) => requireLegacy("syncMcpRevocationIndex").syncMcpRevocationIndex(values),
    dotSubscriptionAuthority: (values) => requireLegacy("dotSubscriptionAuthority").dotSubscriptionAuthority(values),
    eventWakeVersion: () => getSafeLegacyConnector()?.eventWakeVersion() ?? null,
    slackEventsAvailable: () => requireLegacy("slackEventsAvailable").slackEventsAvailable(),
    slackEventEnrollment: (values) => requireLegacy("slackEventEnrollment").slackEventEnrollment(values),
    githubAppsAvailable: () => requireLegacy("githubAppsAvailable").githubAppsAvailable(),
    githubApp: (values) => requireLegacy("githubApp").githubApp(values),
    claimGitHubApp: (values) => requireLegacy("claimGitHubApp").claimGitHubApp(values),
    // Never forward plugin-minted GitHub access tokens to the legacy connector's
    // webhook-binding endpoint. Webhook broker RPCs are added in Stream D3.
    setWebhookBinding: async () => {
      throw new AndrecompCloudConnectorError(
        "OAuth broker plugin does not support legacy webhook binding",
        "CONNECTOR_UNAVAILABLE",
      );
    },
    leaseEvents: (values) => requireLegacy("leaseEvents").leaseEvents(values),
    acknowledgeEventsWithReceipts: (values) => requireLegacy("acknowledgeEventsWithReceipts").acknowledgeEventsWithReceipts(values),
    acknowledgeEvents: (values) => requireLegacy("acknowledgeEvents").acknowledgeEvents(values),
  };
}

function legacyConnectorFromEnv(options: ResolveOAuthBrokerOptions): AndrecompCloudConnector | null {
  if (options.legacyConnector !== undefined) return options.legacyConnector;
  if (options.getLegacyConnector) return options.getLegacyConnector();
  if (options.skipEnvLegacyFallback) return null;
  const config = andrecompCloudConnectorConfigFromEnv(options.env as NodeJS.ProcessEnv | undefined);
  return config ? createAndrecompCloudConnector({ config, now: options.now }) : null;
}

function createLazyLegacyConnectorGetter(options: ResolveOAuthBrokerOptions): () => AndrecompCloudConnector | null {
  let resolved = false;
  let cached: AndrecompCloudConnector | null = null;
  return () => {
    if (resolved) return cached;
    cached = legacyConnectorFromEnv(options);
    resolved = true;
    return cached;
  };
}

/**
 * Resolves the active OAuth broker connector for a company:
 * - When `pinnedBrokerId` is set, resolves ONLY that originating broker and
 *   throws `CONNECTOR_UNAVAILABLE` if it is stopped/disabled/missing.
 * - Otherwise prefers an authorized `oauth.broker.provide` plugin and falls
 *   back to the legacy `andrecomp-cloud-connector` HTTP client only when no
 *   authorized plugin is installed/configured.
 */
export async function resolveOAuthBrokerConnector(
  db: Db,
  options: ResolveOAuthBrokerOptions = {},
): Promise<AndrecompCloudConnector | null> {
  const env = options.env ?? process.env;
  const workerManager = options.pluginWorkerManager ?? getRegisteredPluginWorkerManager(db);
  const getLegacyConnector = createLazyLegacyConnectorGetter(options);

  if (options.pinnedBrokerId) {
    const pinned = parsePinnedOAuthBrokerId(options.pinnedBrokerId);
    if (!pinned) {
      throw new AndrecompCloudConnectorError("OAuth broker binding is invalid", "CONNECTOR_BINDING_MISMATCH");
    }
    if (pinned.kind === "legacy") {
      const legacy = getLegacyConnector();
      if (!legacy) {
        throw new AndrecompCloudConnectorError("Pinned legacy OAuth broker is unavailable", "CONNECTOR_UNAVAILABLE");
      }
      return legacy;
    }
    const authorized = await resolvePinnedPluginBroker(
      db,
      workerManager,
      pinned.pluginKey,
      options.companyId,
      env,
    );
    return createPluginOAuthBrokerAdapter({
      pluginId: authorized.id,
      pluginKey: authorized.pluginKey,
      companyId: options.companyId,
      workerManager: workerManager!,
      initialStatus: authorized.initialStatus,
      getLegacyConnector,
      explicitLegacyConnector: options.legacyConnector,
    });
  }

  if (workerManager) {
    const authorized = await findAuthorizedOAuthBrokerPlugin(db, workerManager, options.companyId, env);
    if (authorized) {
      return createPluginOAuthBrokerAdapter({
        pluginId: authorized.id,
        pluginKey: authorized.pluginKey,
        companyId: options.companyId,
        workerManager,
        initialStatus: authorized.initialStatus,
        getLegacyConnector,
        explicitLegacyConnector: options.legacyConnector,
      });
    }
  }
  return getLegacyConnector();
}

export interface ResolvedOAuthBrokerAvailability {
  profiles: AndrecompCloudConnectorProfileId[];
  source: "plugin" | "legacy" | "none";
}

/**
 * Resolves advertised OAuth broker profiles and their broker source for a
 * company: uses an authorized `oauth.broker.provide` plugin when active,
 * falling back to the legacy env capability reader otherwise.
 */
export async function resolveOAuthBrokerAvailability(
  db: Db,
  options: Omit<ResolveOAuthBrokerOptions, "legacyConnector" | "getLegacyConnector"> & {
    explicitConnector?: AndrecompCloudConnector | null;
  } = {},
): Promise<ResolvedOAuthBrokerAvailability> {
  if (options.explicitConnector !== undefined) {
    if (!options.explicitConnector) {
      return { profiles: [], source: "none" };
    }
    const profiles = await options.explicitConnector.getCapabilities();
    return {
      profiles,
      source: isPluginOAuthBrokerId(options.explicitConnector.brokerId) ? "plugin" : "legacy",
    };
  }
  const env = options.env ?? process.env;
  const workerManager = options.pluginWorkerManager ?? getRegisteredPluginWorkerManager(db);
  if (workerManager) {
    const authorized = await findAuthorizedOAuthBrokerPlugin(db, workerManager, options.companyId, env);
    if (authorized) {
      return {
        profiles: authorized.initialStatus?.capabilities ?? [],
        source: "plugin",
      };
    }
  }
  const profiles = await andrecompCloudConnectorCapabilitiesFromEnv(env as NodeJS.ProcessEnv);
  return {
    profiles,
    source: profiles.length > 0 ? "legacy" : "none",
  };
}

/**
 * Resolves advertised OAuth broker profiles for a company: uses an authorized
 * `oauth.broker.provide` plugin when active, falling back to the legacy env
 * capability reader otherwise.
 */
export async function resolveOAuthBrokerCapabilities(
  db: Db,
  options: Omit<ResolveOAuthBrokerOptions, "legacyConnector" | "getLegacyConnector"> & {
    explicitConnector?: AndrecompCloudConnector | null;
  } = {},
): Promise<AndrecompCloudConnectorProfileId[]> {
  return (await resolveOAuthBrokerAvailability(db, options)).profiles;
}

/**
 * Resolves MCP OAuth callback relay configuration for a company: uses an
 * authorized `oauth.broker.provide` plugin when active, falling back to the
 * legacy env relay reader otherwise.
 */
export async function resolveOAuthBrokerMcpRelayConfig(
  db: Db,
  options: Omit<ResolveOAuthBrokerOptions, "legacyConnector" | "getLegacyConnector"> & {
    explicitConnector?: AndrecompCloudConnector | null;
  } = {},
): Promise<AndrecompCloudMcpOAuthRelayConfig | null> {
  if (options.explicitConnector !== undefined) {
    return (await options.explicitConnector?.mcpOAuthRelay?.getConfig()) ?? null;
  }
  const env = options.env ?? process.env;
  const workerManager = options.pluginWorkerManager ?? getRegisteredPluginWorkerManager(db);
  if (workerManager) {
    const authorized = await findAuthorizedOAuthBrokerPlugin(db, workerManager, options.companyId, env);
    if (authorized) {
      return authorized.initialStatus?.mcpOAuthRelay ?? null;
    }
  }
  return andrecompCloudMcpOAuthRelayFromEnv(env as NodeJS.ProcessEnv);
}
