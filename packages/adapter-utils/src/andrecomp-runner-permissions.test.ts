import { resolveAndrecompRunnerPiThinkingLevel } from "./andrecomp-runner-permissions.js";
import { describe, expect, it } from "vitest";

import {
  ANDRECOMP_RUNNER_DEFAULT_MODELS,
  ANDRECOMP_RUNNER_ACPX_PROFILES,
  ANDRECOMP_RUNNER_IDLE_TIMEOUT_DEFAULT_MS,
  ANDRECOMP_RUNNER_IDLE_TIMEOUT_MAX_MS,
  ANDRECOMP_RUNNER_WARM_IDLE_TIMEOUT_ENV,
  andrecompRunnerTransitionConfig,
  isAndrecompRunnerProvider,
  resolveDefaultAndrecompRunnerIdleTimeoutMs,
  resolveAndrecompRunnerIdleTimeoutMs,
  resolveAndrecompRunnerModel,
  resolveAndrecompRunnerPermissionMode,
  resolveAndrecompRunnerCursorMode,
} from "./andrecomp-runner-permissions.js";

describe("Andrecomp Runner permission defaults", () => {
  it("exposes qualified Kimi Code and Google Antigravity with explicit runtime credentials", () => {
    expect(ANDRECOMP_RUNNER_ACPX_PROFILES.find(profile => profile.value === "kimi"))
      .toMatchObject({ qualified: true, credentialEnvironment: ["KIMI_API_KEY"] });
    expect(ANDRECOMP_RUNNER_ACPX_PROFILES.find(profile => profile.value === "antigravity"))
      .toMatchObject({ qualified: true, credentialEnvironment: ["GEMINI_API_KEY"] });
  });
  it("marks Pi and Copilot qualified with their provider credential bindings", () => {
    expect(ANDRECOMP_RUNNER_ACPX_PROFILES.find(profile => profile.value === "pi"))
      .toMatchObject({ qualified: true, credentialEnvironment: expect.arrayContaining(["OPENROUTER_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"]) });
    expect(ANDRECOMP_RUNNER_ACPX_PROFILES.find(profile => profile.value === "copilot"))
      .toMatchObject({ qualified: true, credentialEnvironment: ["COPILOT_GITHUB_TOKEN"] });
  });
  it("defaults Codex to the only qualified non-interactive mode", () => {
    expect(resolveAndrecompRunnerPermissionMode("codex", undefined)).toBe(
      "never",
    );
    expect(resolveAndrecompRunnerPermissionMode("codex", "on-request")).toBe("never");
    expect(resolveAndrecompRunnerPermissionMode("codex", "untrusted")).toBe("never");
  });

  it("defaults Claude and OpenCode to full auto", () => {
    expect(resolveAndrecompRunnerPermissionMode("opencode", undefined)).toBe(
      "allow",
    );
    expect(resolveAndrecompRunnerPermissionMode("acpx", undefined)).toBe(
      "approve-all",
    );
  });

  it.each(["approve-andrecomp", "approve-reads", "deny-all", "approve-all"])("preserves explicit Claude %s settings", (mode) => {
    expect(resolveAndrecompRunnerPermissionMode("acpx", mode)).toBe(mode);
  });

  it.each([
    ["claude_local", "acpxPermissionMode", "approve-all"],
    ["codex_local", "codexPermissionMode", "never"],
    ["opencode_local", "opencodePermissionMode", "allow"],
    ["pi_local", "acpxPermissionMode", "approve-all"],
    ["grok_local", "acpxPermissionMode", "approve-all"],
  ])("uses full auto when converting %s to the new runner", (adapter, key, value) => {
    expect(andrecompRunnerTransitionConfig(adapter, undefined)).toMatchObject({ [key]: value });
  });

  it("keeps Pi models explicit during conversion", () => {
    expect(andrecompRunnerTransitionConfig("pi_local", undefined)).toMatchObject({ provider: "acpx", acpxAgent: "pi", model: "" });
    expect(andrecompRunnerTransitionConfig("pi_local", "openrouter/provider/model")).toMatchObject({ provider: "acpx", acpxAgent: "pi", model: "openrouter/provider/model" });
  });

  it("keeps Grok's harness and model when converting its adapter", () => {
    expect(andrecompRunnerTransitionConfig("grok_local", "grok-4.7"))
      .toMatchObject({ provider: "acpx", acpxAgent: "grok", model: "grok-4.7" });
  });

  it.each([undefined, "", "grok-build"])("resolves Grok's legacy default %s to the native model", model => {
    expect(andrecompRunnerTransitionConfig("grok_local", model)).toMatchObject({ model: "grok-4.7" });
  });

  it("recognizes only exact provider identifiers", () => {
    expect(isAndrecompRunnerProvider("cursor_cloud")).toBe(true);
    expect(isAndrecompRunnerProvider("codex")).toBe(true);
    expect(isAndrecompRunnerProvider("opencode")).toBe(true);
    expect(isAndrecompRunnerProvider("claude_managed")).toBe(true);
    expect(isAndrecompRunnerProvider("claude_duet")).toBe(true);
    expect(isAndrecompRunnerProvider("aws_agentcore")).toBe(true);
    expect(isAndrecompRunnerProvider("acpx")).toBe(true);
    expect(isAndrecompRunnerProvider("toString")).toBe(false);
    expect(isAndrecompRunnerProvider("__proto__")).toBe(false);
  });

  it("keeps managed provider permissions under the qualified profile", () => {
    expect(resolveAndrecompRunnerPermissionMode("claude_duet", "approve-all")).toBe("provider-managed");
    expect(resolveAndrecompRunnerPermissionMode("cursor_cloud", "never")).toBe("provider-managed");
    expect(resolveAndrecompRunnerPermissionMode("claude_managed", "never"))
      .toBe("provider-managed");
    expect(resolveAndrecompRunnerPermissionMode("aws_agentcore", "approve-all"))
      .toBe("provider-managed");
  });

  it("converts Cursor Cloud without substituting an implicit model or adding command permission controls", () => {
    expect(andrecompRunnerTransitionConfig("cursor_cloud", "custom-model")).toEqual({ provider: "cursor_cloud", model: "custom-model", lifecycleMode: "per_turn" });
    expect(andrecompRunnerTransitionConfig("cursor_cloud", undefined)).toEqual({ provider: "cursor_cloud", model: "", lifecycleMode: "per_turn" });
  });

  it("uses the Codex default for missing or blank models", () => {
    expect(resolveAndrecompRunnerModel("codex", undefined)).toBe(
      ANDRECOMP_RUNNER_DEFAULT_MODELS.codex,
    );
    expect(resolveAndrecompRunnerModel("codex", "   ")).toBe(
      ANDRECOMP_RUNNER_DEFAULT_MODELS.codex,
    );
  });

  it("preserves an explicit Codex model", () => {
    expect(resolveAndrecompRunnerModel("codex", "gpt-5.5")).toBe("gpt-5.5");
    expect(resolveAndrecompRunnerModel("codex", "  gpt-5.5  ")).toBe("gpt-5.5");
  });
});


describe("Cursor session mode admission", () => {
  it.each([undefined, "agent", "plan", "ask"])("retains mode %s with an explicit Cursor default", mode => {
    expect(resolveAndrecompRunnerCursorMode("acpx", "cursor", mode)).toBe(mode ?? "agent");
  });
  it.each([null, "", "auto", "PLAN", true, {}, ["plan"]])("rejects invalid mode %j", mode => {
    expect(() => resolveAndrecompRunnerCursorMode("acpx", "cursor", mode)).toThrow("Cursor session mode");
  });
  it.each([["codex", "cursor"], ["acpx", "copilot"], ["acpx", "pi"], ["acpx", "claude"]])("rejects mode on %s/%s", (provider, agent) => {
    expect(resolveAndrecompRunnerCursorMode(provider, agent, undefined)).toBeUndefined();
    expect(() => resolveAndrecompRunnerCursorMode(provider, agent, "plan")).toThrow("only for Cursor");
  });
});

describe("Pi thinking configuration", () => {
  it.each([undefined, "off", "low", "high", "max"] as const)("persists exact level %s with low as the fresh-config default", value => {
    expect(resolveAndrecompRunnerPiThinkingLevel("acpx", "pi", value)).toBe(value ?? "low");
  });
  it.each(["medium", "minimal", "xhigh", "", null, 1])("rejects unsupported alias %s", value => {
    expect(() => resolveAndrecompRunnerPiThinkingLevel("acpx", "pi", value)).toThrow();
  });
  it("rejects foreign provider settings", () => {
    expect(() => resolveAndrecompRunnerPiThinkingLevel("codex", "pi", "low")).toThrow(/only/);
    expect(() => resolveAndrecompRunnerPiThinkingLevel("acpx", "cursor", "low")).toThrow(/only/);
    expect(resolveAndrecompRunnerPiThinkingLevel("codex", undefined, undefined)).toBeUndefined();
  });
});

describe("Warm runner idle timeout default resolution", () => {
  it("reads ANDRECOMP_RUNNER_WARM_IDLE_TIMEOUT_MS, clamps to [30_000, 1_800_000], and falls back to 300_000 when invalid", () => {
    expect(resolveDefaultAndrecompRunnerIdleTimeoutMs({})).toBe(ANDRECOMP_RUNNER_IDLE_TIMEOUT_DEFAULT_MS);
    expect(resolveDefaultAndrecompRunnerIdleTimeoutMs({ [ANDRECOMP_RUNNER_WARM_IDLE_TIMEOUT_ENV]: "600000" })).toBe(600_000);
    expect(resolveDefaultAndrecompRunnerIdleTimeoutMs({ [ANDRECOMP_RUNNER_WARM_IDLE_TIMEOUT_ENV]: " 900000 " })).toBe(900_000);
    // Clamps low and high positive integer values to [30_000, 1_800_000].
    expect(resolveDefaultAndrecompRunnerIdleTimeoutMs({ [ANDRECOMP_RUNNER_WARM_IDLE_TIMEOUT_ENV]: "1" })).toBe(30_000);
    expect(resolveDefaultAndrecompRunnerIdleTimeoutMs({ [ANDRECOMP_RUNNER_WARM_IDLE_TIMEOUT_ENV]: "29999" })).toBe(30_000);
    expect(resolveDefaultAndrecompRunnerIdleTimeoutMs({ [ANDRECOMP_RUNNER_WARM_IDLE_TIMEOUT_ENV]: "86400000" })).toBe(1_800_000);
    expect(resolveDefaultAndrecompRunnerIdleTimeoutMs({ [ANDRECOMP_RUNNER_WARM_IDLE_TIMEOUT_ENV]: String(ANDRECOMP_RUNNER_IDLE_TIMEOUT_MAX_MS + 1) })).toBe(1_800_000);
    // Invalid, non-integer, or zero values fall back to 300_000.
    expect(resolveDefaultAndrecompRunnerIdleTimeoutMs({ [ANDRECOMP_RUNNER_WARM_IDLE_TIMEOUT_ENV]: "0" })).toBe(ANDRECOMP_RUNNER_IDLE_TIMEOUT_DEFAULT_MS);
    expect(resolveDefaultAndrecompRunnerIdleTimeoutMs({ [ANDRECOMP_RUNNER_WARM_IDLE_TIMEOUT_ENV]: "-100" })).toBe(ANDRECOMP_RUNNER_IDLE_TIMEOUT_DEFAULT_MS);
    expect(resolveDefaultAndrecompRunnerIdleTimeoutMs({ [ANDRECOMP_RUNNER_WARM_IDLE_TIMEOUT_ENV]: "600000ms" })).toBe(ANDRECOMP_RUNNER_IDLE_TIMEOUT_DEFAULT_MS);
    expect(resolveAndrecompRunnerIdleTimeoutMs(undefined, 600_000)).toBe(600_000);
    expect(resolveAndrecompRunnerIdleTimeoutMs(120_000, 600_000)).toBe(120_000);
    expect(resolveAndrecompRunnerIdleTimeoutMs(undefined, -1)).toBe(ANDRECOMP_RUNNER_IDLE_TIMEOUT_DEFAULT_MS);
  });
});
