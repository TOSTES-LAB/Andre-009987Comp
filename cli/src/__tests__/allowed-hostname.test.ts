import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AndrecompConfig } from "../config/schema.js";
import { addAllowedHostname } from "../commands/allowed-hostname.js";

const clack = vi.hoisted(() => ({
  message: vi.fn(),
}));

vi.mock("@clack/prompts", () => ({
  log: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    message: clack.message,
  },
}));

function createTempConfigPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "andrecomp-allowed-hostname-"));
  return path.join(dir, "config.json");
}

function writeBaseConfig(
  configPath: string,
  server: Pick<AndrecompConfig["server"], "deploymentMode" | "exposure" | "host"> = {
    deploymentMode: "authenticated",
    exposure: "private",
    host: "0.0.0.0",
  },
) {
  const base: AndrecompConfig = {
    $meta: {
      version: 1,
      updatedAt: new Date("2026-01-01T00:00:00.000Z").toISOString(),
      source: "configure",
    },
    database: {
      mode: "embedded-postgres",
      embeddedPostgresDataDir: "/tmp/andrecomp-db",
      embeddedPostgresPort: 54329,
      backup: {
        enabled: true,
        intervalMinutes: 60,
        retentionDays: 30,
        dir: "/tmp/andrecomp-backups",
      },
    },
    logging: {
      mode: "file",
      logDir: "/tmp/andrecomp-logs",
    },
    server: {
      ...server,
      port: 3100,
      allowedHostnames: [],
      serveUi: true,
    },
    auth: {
      baseUrlMode: "auto",
      disableSignUp: false,
    },
    telemetry: {
      enabled: true,
    },
    storage: {
      provider: "local_disk",
      localDisk: { baseDir: "/tmp/andrecomp-storage" },
      s3: {
        bucket: "andrecomp",
        region: "us-east-1",
        prefix: "",
        forcePathStyle: false,
      },
    },
    secrets: {
      provider: "local_encrypted",
      strictMode: false,
      localEncrypted: { keyFilePath: "/tmp/andrecomp-secrets/master.key" },
    },
  };
  fs.writeFileSync(configPath, JSON.stringify(base, null, 2));
}

function printedMessages() {
  return clack.message.mock.calls.map(([text]) => String(text));
}

describe("allowed-hostname command", () => {
  beforeEach(() => {
    clack.message.mockClear();
  });

  it("adds and normalizes hostnames", async () => {
    const configPath = createTempConfigPath();
    writeBaseConfig(configPath);

    await addAllowedHostname("https://Dotta-MacBook-Pro:3100", { config: configPath });
    await addAllowedHostname("dotta-macbook-pro", { config: configPath });

    const raw = JSON.parse(fs.readFileSync(configPath, "utf-8")) as AndrecompConfig;
    expect(raw.server.allowedHostnames).toEqual(["dotta-macbook-pro"]);
  });

  it.each([
    ["local_trusted", "private", "127.0.0.1"],
    ["authenticated", "private", "0.0.0.0"],
  ] as const)("prints no enforcement note in %s/%s mode", async (deploymentMode, exposure, host) => {
    const configPath = createTempConfigPath();
    writeBaseConfig(configPath, { deploymentMode, exposure, host });

    await addAllowedHostname("dev.example.com", { config: configPath });

    expect(printedMessages().some((text) => text.includes("enforced"))).toBe(false);
  });

  it("says that authenticated/public mode does not enforce the list", async () => {
    const configPath = createTempConfigPath();
    writeBaseConfig(configPath, { deploymentMode: "authenticated", exposure: "public", host: "0.0.0.0" });
    const config = JSON.parse(fs.readFileSync(configPath, "utf-8")) as AndrecompConfig;
    config.auth = { ...config.auth, baseUrlMode: "explicit", publicBaseUrl: "https://andrecomp.example.com" };
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));

    await addAllowedHostname("dev.example.com", { config: configPath });

    expect(printedMessages().some((text) => text.includes("Allowed hostnames are not enforced in authenticated/public mode."))).toBe(true);
  });
});
