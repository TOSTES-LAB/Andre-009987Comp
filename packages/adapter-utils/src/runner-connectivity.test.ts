import { describe, expect, it, vi } from "vitest";
import type { AdapterExecutionTarget } from "./execution-target.js";
import {
  buildDirectRunnerConnectUrl,
  resolveConfiguredRunnerPublicUrl,
  resolveAndrecompRunnerTransport,
  type RunnerIngressEndpoint,
} from "./runner-connectivity.js";

const capabilities = {
  reusableLeases: false,
  nativeSyncIn: false,
  nativeSyncOut: false,
  persistentProcessSessions: true,
  independentControlCommands: true,
  incrementalSessionOutput: true,
  concurrentSyncOperations: false,
  duplexCommandStream: false,
  runnerWebSocketIngress: true,
} as const;

function ingress(): RunnerIngressEndpoint {
  const endpoint: RunnerIngressEndpoint = {
    kind: "authenticated_websocket",
    websocketUrl:
      "wss://43127-sandbox.proxy.daytona.test/api/runner/v1/connect/00000000-0000-4000-8000-000000000001",
    secretHeaders: [{ name: "X-Daytona-Preview-Token", value: "secret" }],
    generation: "generation-1",
    refresh: async () => endpoint,
    close: async () => undefined,
  };
  return endpoint;
}

describe("andrecomp runner transport routing", () => {
  it("keeps same-host runnerd on plaintext loopback", async () => {
    const result = await resolveAndrecompRunnerTransport({
      target: { kind: "local" },
      runId: "00000000-0000-4000-8000-000000000001",
      localConnectUrl:
        "ws://127.0.0.1:3100/api/runner/v1/connect/00000000-0000-4000-8000-000000000001",
      runnerIngressAuthorized: false,
    });
    expect(result.mode).toBe("local_loopback");
  });

  it("selects provider ingress for Daytona-style capability even when a public URL exists", async () => {
    const getRunnerIngressEndpoint = vi.fn(async () => ingress());
    const target: AdapterExecutionTarget = {
      kind: "remote",
      transport: "sandbox",
      providerKey: "daytona",
      remoteCwd: "/workspace",
      leaseId: "lease-1",
      effectiveCapabilities: capabilities,
      getRunnerIngressEndpoint,
    };
    const result = await resolveAndrecompRunnerTransport({
      target,
      runId: "00000000-0000-4000-8000-000000000001",
      localConnectUrl: "ws://127.0.0.1/unused",
      runnerPublicUrl: "wss://andrecomp.example.test",
      runnerIngressAuthorized: true,
    });
    expect(result.mode).toBe("provider_ingress");
    expect(getRunnerIngressEndpoint).toHaveBeenCalledOnce();
  });

  it("accepts the deprecated ingress input alias for existing consumers", async () => {
    const target: AdapterExecutionTarget = {
      kind: "remote",
      transport: "sandbox",
      providerKey: "daytona",
      remoteCwd: "/workspace",
      leaseId: "lease-legacy",
      effectiveCapabilities: capabilities,
      getRunnerIngressEndpoint: vi.fn(async () => ingress()),
    };

    const result = await resolveAndrecompRunnerTransport({
      target,
      runId: "00000000-0000-4000-8000-000000000001",
      localConnectUrl: "ws://127.0.0.1/unused",
      enableRunnerPreviewIngress: true,
    });

    expect(result.mode).toBe("provider_ingress");
  });

  it("lets resolved authorization override the deprecated ingress alias", async () => {
    const getRunnerIngressEndpoint = vi.fn(async () => ingress());
    const target: AdapterExecutionTarget = {
      kind: "remote",
      transport: "sandbox",
      providerKey: "daytona",
      remoteCwd: "/workspace",
      leaseId: "lease-1",
      effectiveCapabilities: capabilities,
      getRunnerIngressEndpoint,
    };
    await expect(
      resolveAndrecompRunnerTransport({
        target,
        runId: "00000000-0000-4000-8000-000000000001",
        localConnectUrl: "ws://127.0.0.1/unused",
        runnerPublicUrl: "wss://andrecomp.example.test",
        runnerIngressAuthorized: false,
        enableRunnerPreviewIngress: true,
      }),
    ).rejects.toMatchObject({ code: "runner_ingress_unavailable" });
    const missingAuthorization = {
      target,
      runId: "00000000-0000-4000-8000-000000000002",
      localConnectUrl: "ws://127.0.0.1/unused",
    } as Parameters<typeof resolveAndrecompRunnerTransport>[0];
    await expect(
      resolveAndrecompRunnerTransport(missingAuthorization),
    ).rejects.toMatchObject({ code: "runner_ingress_unavailable" });
    expect(getRunnerIngressEndpoint).not.toHaveBeenCalled();
  });

  it("selects direct WSS only for a remote target with an explicit URL", async () => {
    const target: AdapterExecutionTarget = {
      kind: "remote",
      transport: "ssh",
      remoteCwd: "/workspace",
      spec: {
        host: "runner.internal",
        port: 22,
        username: "runner",
        remoteWorkspacePath: "/workspace",
        remoteCwd: "/workspace",
        privateKey: null,
        knownHosts: null,
        strictHostKeyChecking: true,
      },
    };
    const result = await resolveAndrecompRunnerTransport({
      target,
      runId: "00000000-0000-4000-8000-000000000001",
      localConnectUrl: "ws://127.0.0.1/unused",
      runnerPublicUrl: "wss://andrecomp.example.test/runner-base/",
      runnerCaBundlePath: "/etc/andrecomp/runner-ca.pem",
      runnerIngressAuthorized: false,
    });
    expect(result).toEqual({
      mode: "direct_outbound",
      connectUrl:
        "wss://andrecomp.example.test/runner-base/api/runner/v1/connect/00000000-0000-4000-8000-000000000001",
      caBundlePath: "/etc/andrecomp/runner-ca.pem",
    });
  });

  it("selects an SSH loopback tunnel for SSH targets when no public URL is set", async () => {
    const tunnelEndpoint: RunnerIngressEndpoint = {
      kind: "ssh_loopback_websocket",
      websocketUrl:
        "ws://127.0.0.1:54321/api/runner/v1/connect/00000000-0000-4000-8000-000000000001",
      secretHeaders: [],
      generation: "ssh-tunnel-1",
      refresh: async () => tunnelEndpoint,
      close: async () => undefined,
    };
    const acquireSshRunnerIngress = vi.fn(async () => ({
      remotePort: 43128,
      ingress: tunnelEndpoint,
    }));
    const target: AdapterExecutionTarget = {
      kind: "remote",
      transport: "ssh",
      remoteCwd: "/workspace",
      spec: {
        host: "runner.internal",
        port: 22,
        username: "runner",
        remoteWorkspacePath: "/workspace",
        remoteCwd: "/workspace",
        privateKey: null,
        knownHosts: null,
        strictHostKeyChecking: true,
      },
    };
    const result = await resolveAndrecompRunnerTransport({
      target,
      runId: "00000000-0000-4000-8000-000000000001",
      localConnectUrl: "ws://127.0.0.1/unused",
      runnerIngressAuthorized: false,
      acquireSshRunnerIngress,
    });
    expect(acquireSshRunnerIngress).toHaveBeenCalledWith({
      spec: target.spec,
      path: "/api/runner/v1/connect/00000000-0000-4000-8000-000000000001",
    });
    expect(result).toEqual({
      mode: "ssh_tunnel",
      listenAddress: "127.0.0.1",
      listenPort: 43128,
      listenPath: "/api/runner/v1/connect/00000000-0000-4000-8000-000000000001",
      ingress: tunnelEndpoint,
    });

    acquireSshRunnerIngress.mockClear();
    await resolveAndrecompRunnerTransport({
      target,
      runId: "00000000-0000-4000-8000-000000000001",
      localConnectUrl: "ws://127.0.0.1/unused",
      runnerIngressAuthorized: false,
      acquireSshRunnerIngress,
      sshRunnerRemotePort: 43128,
    });
    expect(acquireSshRunnerIngress).toHaveBeenCalledWith({
      spec: target.spec,
      path: "/api/runner/v1/connect/00000000-0000-4000-8000-000000000001",
      remotePort: 43128,
    });

    await expect(
      resolveAndrecompRunnerTransport({
        target,
        runId: "00000000-0000-4000-8000-000000000001",
        localConnectUrl: "ws://127.0.0.1/unused",
        runnerIngressAuthorized: false,
      }),
    ).rejects.toMatchObject({ code: "runner_ingress_unavailable" });
  });

  it("fails the selected ingress mode without falling through to direct WSS", async () => {
    const target: AdapterExecutionTarget = {
      kind: "remote",
      transport: "sandbox",
      providerKey: "daytona",
      remoteCwd: "/workspace",
      leaseId: "lease-1",
      effectiveCapabilities: capabilities,
      getRunnerIngressEndpoint: async () => {
        throw new Error("preview unavailable");
      },
    };
    await expect(
      resolveAndrecompRunnerTransport({
        target,
        runId: "00000000-0000-4000-8000-000000000001",
        localConnectUrl: "ws://127.0.0.1/unused",
        runnerPublicUrl: "wss://andrecomp.example.test",
        runnerIngressAuthorized: true,
      }),
    ).rejects.toThrow("preview unavailable");
  });

  it("never routes an ingress-required sandbox provider through direct outbound when ingress capability is unavailable", async () => {
    const target: AdapterExecutionTarget = {
      kind: "remote",
      transport: "sandbox",
      providerKey: "custom-sandbox",
      remoteCwd: "/workspace",
      leaseId: "lease-1",
      requireRunnerWebSocketIngress: true,
      effectiveCapabilities: {
        ...capabilities,
        runnerWebSocketIngress: false,
      },
    };
    await expect(
      resolveAndrecompRunnerTransport({
        target,
        runId: "00000000-0000-4000-8000-000000000001",
        localConnectUrl: "ws://127.0.0.1/unused",
        runnerPublicUrl: "wss://andrecomp.example.test",
        runnerIngressAuthorized: true,
      }),
    ).rejects.toMatchObject({ code: "runner_ingress_unavailable" });
  });

  it.each([
    "ws://andrecomp.example.test",
    "wss://user@andrecomp.example.test",
    "wss://andrecomp.example.test?token=secret",
    "wss://andrecomp.example.test#fragment",
  ])("rejects unsafe direct runner URL %s", (runnerPublicUrl) => {
    expect(() =>
      buildDirectRunnerConnectUrl({
        runnerPublicUrl,
        runId: "00000000-0000-4000-8000-000000000001",
      }),
    ).toThrow();
  });

  describe("resolveConfiguredRunnerPublicUrl", () => {
    const nonIngressSandboxTarget: AdapterExecutionTarget = {
      kind: "remote",
      transport: "sandbox",
      providerKey: "azure-foundry",
      remoteCwd: "/workspace",
      effectiveCapabilities: {
        ...capabilities,
        runnerWebSocketIngress: false,
      },
    };

    const sshTarget: AdapterExecutionTarget = {
      kind: "remote",
      transport: "ssh",
      remoteCwd: "/workspace",
      spec: {
        host: "runner.internal",
        port: 22,
        username: "runner",
        remoteWorkspacePath: "/workspace",
        remoteCwd: "/workspace",
        privateKey: null,
        knownHosts: null,
        strictHostKeyChecking: true,
      },
    };

    it("derives wss:// URL from HTTPS ANDRECOMP_PUBLIC_URL for non-ingress remote sandbox targets", () => {
      expect(
        resolveConfiguredRunnerPublicUrl({
          env: { ANDRECOMP_PUBLIC_URL: "https://andrecomp.example.test" },
          target: nonIngressSandboxTarget,
        }),
      ).toBe("wss://andrecomp.example.test");

      expect(
        resolveConfiguredRunnerPublicUrl({
          env: { ANDRECOMP_PUBLIC_URL: "https://andrecomp.example.test:8443/base/" },
          target: {
            kind: "remote",
            transport: "sandbox",
            providerKey: "azure-foundry",
            remoteCwd: "/workspace",
          },
        }),
      ).toBe("wss://andrecomp.example.test:8443/base");
    });

    it("returns explicit ANDRECOMP_RUNNER_PUBLIC_URL verbatim over ANDRECOMP_PUBLIC_URL", () => {
      expect(
        resolveConfiguredRunnerPublicUrl({
          env: {
            ANDRECOMP_RUNNER_PUBLIC_URL: "  wss://runner.example.test  ",
            ANDRECOMP_PUBLIC_URL: "https://andrecomp.example.test",
          },
          target: nonIngressSandboxTarget,
        }),
      ).toBe("wss://runner.example.test");

      expect(
        resolveConfiguredRunnerPublicUrl({
          env: {
            ANDRECOMP_RUNNER_PUBLIC_URL: "ws://insecure.example.test",
            ANDRECOMP_PUBLIC_URL: "https://andrecomp.example.test",
          },
          target: nonIngressSandboxTarget,
        }),
      ).toBe("ws://insecure.example.test");
    });

    it.each([
      "",
      "   ",
      "not-a-valid-url",
      "http://127.0.0.1:3100",
      "http://andrecomp.example.test",
      "wss://andrecomp.example.test",
      "https://user@andrecomp.example.test",
      "https://user:secret@andrecomp.example.test",
      "https://andrecomp.example.test?token=secret",
      "https://andrecomp.example.test#fragment",
    ])("returns null for non-HTTPS or unsafe ANDRECOMP_PUBLIC_URL %j", (publicUrl) => {
      expect(
        resolveConfiguredRunnerPublicUrl({
          env: {
            ANDRECOMP_RUNNER_PUBLIC_URL: "",
            ANDRECOMP_PUBLIC_URL: publicUrl,
          },
          target: nonIngressSandboxTarget,
        }),
      ).toBeNull();
    });

    it("does not derive from ANDRECOMP_PUBLIC_URL for ssh, local, null, or ingress-capable sandbox targets", () => {
      const env = {
        ANDRECOMP_RUNNER_PUBLIC_URL: "",
        ANDRECOMP_PUBLIC_URL: "https://andrecomp.example.test",
      };

      expect(resolveConfiguredRunnerPublicUrl({ env, target: sshTarget })).toBeNull();
      expect(resolveConfiguredRunnerPublicUrl({ env, target: { kind: "local" } })).toBeNull();
      expect(resolveConfiguredRunnerPublicUrl({ env, target: null })).toBeNull();
      expect(resolveConfiguredRunnerPublicUrl({ env })).toBeNull();
      expect(
        resolveConfiguredRunnerPublicUrl({
          env,
          target: {
            kind: "remote",
            transport: "sandbox",
            providerKey: "daytona",
            remoteCwd: "/workspace",
            effectiveCapabilities: capabilities,
          },
        }),
      ).toBeNull();
      expect(
        resolveConfiguredRunnerPublicUrl({
          env,
          target: {
            kind: "remote",
            transport: "sandbox",
            providerKey: "custom-sandbox",
            remoteCwd: "/workspace",
            requireRunnerWebSocketIngress: true,
            effectiveCapabilities: {
              ...capabilities,
              runnerWebSocketIngress: false,
            },
          },
        }),
      ).toBeNull();
    });
  });
});
