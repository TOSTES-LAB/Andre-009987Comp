import { isUuidLike } from "@andrecomp/shared";

export class AndrecompRunnerProviderProfileError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly detailReason?: string,
  ) {
    super(message);
    this.name = "AndrecompRunnerProviderProfileError";
  }
}

export function optionalString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

/** Configuration can be saved before pairing; task admission requires a binding. */
export function validateAndrecompRunnerDotConfig(config: Record<string, unknown>, requireBinding = true): string | null {
  const bindingId = optionalString(config.dotBindingId);
  const invalidSettings =
    Boolean(bindingId && !/^[0-9a-f-]{36}$/i.test(bindingId))
    || config.allowUnmeteredProvider !== true
    || Boolean(config.lifecycleMode && config.lifecycleMode !== "per_turn")
    || Boolean(optionalString(config.model));
  if (invalidSettings || (requireBinding && !bindingId)) {
    throw new AndrecompRunnerProviderProfileError(
      "andrecomp_runner_dot_config_invalid",
      "Dot requires per-turn lifecycle and explicit externally billed, unmetered-provider acknowledgement. Pair a binding before assigning work.",
      invalidSettings ? "dot_config_invalid" : "dot_pairing_required",
    );
  }
  return bindingId;
}

/** Closed personal runtime configuration; model and workspace grants are excluded. */
export function validateAndrecompRunnerMuseConfig(config: Record<string, unknown>, requireBinding = true): string | null {
  const bindingId = optionalString(config.museBindingId);
  if ((requireBinding && !bindingId) || (bindingId && !/^[0-9a-f-]{36}$/i.test(bindingId))
      || config.allowUnmeteredProvider !== true || (config.lifecycleMode && config.lifecycleMode !== "per_turn")
      || optionalString(config.model) || config.dotWorkspaceAccess === true || config.dotAttachmentAccess === true) {
    throw new AndrecompRunnerProviderProfileError("andrecomp_runner_muse_config_invalid", "Muse requires a paired personal-agent binding, per-turn lifecycle and unavailable-usage acknowledgement.");
  }
  return bindingId;
}

export function validateAndrecompRunnerDuetConfig(config: Record<string, unknown>, requireBinding = true): string | null {
  const bindingId = optionalString(config.externalBindingId);
  if ((requireBinding && !bindingId) || (config.externalBindingId != null && !isUuidLike(bindingId))
      || config.allowUnmeteredProvider !== true || (config.lifecycleMode && config.lifecycleMode !== "per_turn")
      || optionalString(config.model) || config.dotWorkspaceAccess === true || config.dotAttachmentAccess === true
      || optionalString(config.cwd) || optionalString(config.command) || config.dotBindingId || config.museBindingId) {
    throw new AndrecompRunnerProviderProfileError(
      "andrecomp_runner_duet_config_invalid",
      "Claude Duet requires a paired per-turn session and acknowledgment of unreported provider spending. Workspace, shell and attachment access are unavailable.",
    );
  }
  return bindingId;
}

export function validateAndrecompRunnerGrokConfig(config: Record<string, unknown>, requireBinding = true): string | null {
  const bindingId = optionalString(config.externalBindingId);
  if ((requireBinding && !bindingId) || (bindingId && !/^[0-9a-f-]{36}$/i.test(bindingId))
      || config.allowUnmeteredProvider !== true || (config.lifecycleMode && config.lifecycleMode !== "per_turn")
      || optionalString(config.model) || config.dotWorkspaceAccess === true || config.dotAttachmentAccess === true
      || optionalString(config.cwd) || optionalString(config.command)) {
    throw new AndrecompRunnerProviderProfileError("andrecomp_runner_grok_config_invalid", "Grok Bot requires a bound per-turn work session and an explicit acknowledgement of unreported provider spending. Andrecomp workspace, shell and third-party app tools are unavailable.");
  }
  return bindingId;
}
