import { describe, expect, it } from "vitest";
import { pluginTaskConfiguredEnvironment } from "./plugin-configured-environment.js";
import { nativeProcessReuseKey } from "./native-session-executor.js";

describe("pluginTaskConfiguredEnvironment", () => {
  it("forwards OpenCode model context and output limits for remote opencode tasks without leaking secrets", () => {
    const resolved = pluginTaskConfiguredEnvironment(
      {
        ANDRECOMP_AI_PROVIDER_URL: "https://api.inference.boundless.network/v1",
        ANDRECOMP_AI_PROVIDER_KEY: "secret-boundless-key",
        ANDRECOMP_AI_PROVIDER_CONTEXT_WINDOW: "1048576",
        ANDRECOMP_AI_PROVIDER_OUTPUT_LIMIT: "65536",
      },
      "opencode",
    );

    expect(resolved).toEqual({
      ANDRECOMP_AI_PROVIDER_CONTEXT_WINDOW: "1048576",
      ANDRECOMP_AI_PROVIDER_OUTPUT_LIMIT: "65536",
    });
  });

  it("does not forward OpenCode model limits to unrelated harnesses", () => {
    const resolved = pluginTaskConfiguredEnvironment(
      {
        ANDRECOMP_AI_PROVIDER_CONTEXT_WINDOW: "1048576",
        ANDRECOMP_AI_PROVIDER_OUTPUT_LIMIT: "65536",
      },
      "claude",
    );

    expect(resolved).toEqual({});
  });

  it("keeps Codex routed provider variables scoped to codex", () => {
    const resolved = pluginTaskConfiguredEnvironment(
      {
        ANDRECOMP_AI_PROVIDER_URL: "https://gateway.example.test/v1",
        ANDRECOMP_AI_PROVIDER_AUTH: "bearer",
        ANDRECOMP_AI_PROVIDER_OPENROUTER: "1",
        ANDRECOMP_AI_PROVIDER_KEY: "secret-key",
      },
      "codex",
    );

    expect(resolved).toEqual({
      ANDRECOMP_AI_PROVIDER_URL: "https://gateway.example.test/v1",
      ANDRECOMP_AI_PROVIDER_AUTH: "bearer",
      ANDRECOMP_AI_PROVIDER_OPENROUTER: "1",
    });
  });
});

describe("nativeProcessReuseKey for OpenCode model limits", () => {
  const reuseKey = (runnerEnvironment?: NodeJS.ProcessEnv) =>
    nativeProcessReuseKey({
      execution: {
        binding: { companyId: "company-1", agentId: "agent-1", issueId: "issue-1", runId: "run-1" },
        session: { normalizedSessionId: "session-1", driverKind: "opencode_server" },
        provider: { kind: "opencode", model: "andrecomp/boundless/deepseek-v4.1-flash-1214-abliterated" },
        workspace: { access: "none" },
      },
      runnerEnvironment,
    } as unknown as Parameters<typeof nativeProcessReuseKey>[0]);

  it("changes the reuse key when OpenCode context or output limits change or are removed, and stays stable when unchanged or absent", () => {
    const absentA = reuseKey({});
    const absentB = reuseKey({ ANDRECOMP_AI_PROVIDER_CONTEXT_WINDOW: "   " });
    expect(absentA).toBeTruthy();
    expect(absentA).toBe(absentB);

    const with1M = reuseKey({
      ANDRECOMP_AI_PROVIDER_CONTEXT_WINDOW: "1048576",
      ANDRECOMP_AI_PROVIDER_OUTPUT_LIMIT: "65536",
    });
    const with1MSame = reuseKey({
      ANDRECOMP_AI_PROVIDER_CONTEXT_WINDOW: " 1048576 ",
      ANDRECOMP_AI_PROVIDER_OUTPUT_LIMIT: "65536",
    });
    expect(with1M).toBe(with1MSame);
    expect(with1M).not.toBe(absentA);

    const changedContext = reuseKey({
      ANDRECOMP_AI_PROVIDER_CONTEXT_WINDOW: "262144",
      ANDRECOMP_AI_PROVIDER_OUTPUT_LIMIT: "65536",
    });
    expect(changedContext).not.toBe(with1M);

    const changedOutput = reuseKey({
      ANDRECOMP_AI_PROVIDER_CONTEXT_WINDOW: "1048576",
      ANDRECOMP_AI_PROVIDER_OUTPUT_LIMIT: "32768",
    });
    expect(changedOutput).not.toBe(with1M);

    const removedOutput = reuseKey({
      ANDRECOMP_AI_PROVIDER_CONTEXT_WINDOW: "1048576",
    });
    expect(removedOutput).not.toBe(with1M);
    expect(removedOutput).not.toBe(absentA);
  });
});
