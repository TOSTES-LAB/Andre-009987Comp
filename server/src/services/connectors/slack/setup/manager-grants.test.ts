import { generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { createSlackManagerGrants } from "./manager-grants.js";
import type { SlackRegistrationStore } from "./registration.js";

const ENV_KEYS = [
  "ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN",
  "ANDRECOMP_MANAGED_CONFIG",
  "ANDRECOMP_SLACK_MANAGED_SETUP_ENABLED",
  "ANDRECOMP_CLOUD_CONNECTOR_BASE_URL",
  "ANDRECOMP_CLOUD_CONNECTOR_ENVIRONMENT",
  "ANDRECOMP_CLOUD_CONNECTOR_INSTANCE_ID",
  "ANDRECOMP_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY",
  "ANDRECOMP_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY",
  "ANDRECOMP_ID_CONNECTOR_INSTANCE_ID",
] as const;

const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

function setEnv(values: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>) {
  for (const key of ENV_KEYS) {
    if (!(key in savedEnv)) savedEnv[key] = process.env[key];
    const next = values[key];
    if (next === undefined) delete process.env[key];
    else process.env[key] = next;
  }
}

function rawPrivateKey(type: "ed25519" | "x25519") {
  const { privateKey } = type === "ed25519" ? generateKeyPairSync("ed25519") : generateKeyPairSync("x25519");
  return Buffer.from(privateKey.export({ format: "jwk" }).d as string, "base64url").toString("base64url");
}

function minimalStore(): SlackRegistrationStore {
  return {
    db: {} as SlackRegistrationStore["db"],
    options: {
      publicOrigin: () => "https://andrecomp.andrecomp.app",
      webhookOrigin: () => "https://andrecomp.andrecomp.app",
      withLock: async <T>(_id: string, fn: (lease: { assertOwned: () => Promise<void> }) => Promise<T>) => fn({ assertOwned: async () => {} }),
    },
    endpoint: async () => { throw new Error("unused"); },
    origin: (value: string) => new URL(value).origin,
    api: async () => { throw new Error("unused"); },
  } as unknown as SlackRegistrationStore;
}

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (key in savedEnv) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
      delete savedEnv[key];
    }
  }
});

describe("createSlackManagerGrants defaultMethod on Cloud vs self-hosted", () => {
  it("selects managed setup by default on Cloud stacks when ANDRECOMP_SLACK_MANAGED_SETUP_ENABLED is unset", () => {
    setEnv({
      ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: "tenant-token-fixture",
      ANDRECOMP_SLACK_MANAGED_SETUP_ENABLED: undefined,
      ANDRECOMP_CLOUD_CONNECTOR_BASE_URL: "https://my.andrecomp.app",
      ANDRECOMP_CLOUD_CONNECTOR_ENVIRONMENT: "production",
      ANDRECOMP_CLOUD_CONNECTOR_INSTANCE_ID: "stack-andrecomp",
      ANDRECOMP_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY: rawPrivateKey("ed25519"),
      ANDRECOMP_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY: rawPrivateKey("x25519"),
    });
    const grants = createSlackManagerGrants(minimalStore());
    expect(grants.defaultMethod()).toBe("managed");
  });

  it("stays automatic on self-hosted instances even when managed env flag is set", () => {
    setEnv({
      ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: undefined,
      ANDRECOMP_MANAGED_CONFIG: undefined,
      ANDRECOMP_SLACK_MANAGED_SETUP_ENABLED: "true",
      ANDRECOMP_CLOUD_CONNECTOR_BASE_URL: "https://my.andrecomp.app",
      ANDRECOMP_CLOUD_CONNECTOR_ENVIRONMENT: "production",
      ANDRECOMP_CLOUD_CONNECTOR_INSTANCE_ID: "self-hosted-1",
      ANDRECOMP_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY: rawPrivateKey("ed25519"),
      ANDRECOMP_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY: rawPrivateKey("x25519"),
    });
    const grants = createSlackManagerGrants(minimalStore());
    expect(grants.defaultMethod()).toBe("automatic");
  });

  it("stays automatic on Cloud stacks when ANDRECOMP_SLACK_MANAGED_SETUP_ENABLED is set to a falsy kill-switch value", () => {
    for (const value of ["false", " FALSE ", "0", "no", "off"]) {
      setEnv({
        ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: "tenant-token-fixture",
        ANDRECOMP_SLACK_MANAGED_SETUP_ENABLED: value,
        ANDRECOMP_CLOUD_CONNECTOR_BASE_URL: "https://my.andrecomp.app",
        ANDRECOMP_CLOUD_CONNECTOR_ENVIRONMENT: "production",
        ANDRECOMP_CLOUD_CONNECTOR_INSTANCE_ID: "stack-andrecomp",
        ANDRECOMP_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY: rawPrivateKey("ed25519"),
        ANDRECOMP_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY: rawPrivateKey("x25519"),
      });
      const grants = createSlackManagerGrants(minimalStore());
      expect(grants.defaultMethod(), `value=${JSON.stringify(value)}`).toBe("automatic");
    }
  });

  it("stays automatic on Cloud stacks when Cloud connector env config is absent", () => {
    setEnv({
      ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: "tenant-token-fixture",
      ANDRECOMP_SLACK_MANAGED_SETUP_ENABLED: undefined,
      ANDRECOMP_CLOUD_CONNECTOR_BASE_URL: undefined,
      ANDRECOMP_CLOUD_CONNECTOR_ENVIRONMENT: undefined,
      ANDRECOMP_CLOUD_CONNECTOR_INSTANCE_ID: undefined,
      ANDRECOMP_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY: undefined,
      ANDRECOMP_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY: undefined,
      ANDRECOMP_ID_CONNECTOR_INSTANCE_ID: undefined,
    });
    const grants = createSlackManagerGrants(minimalStore());
    expect(grants.defaultMethod()).toBe("automatic");
  });

  it("falls back to automatic on Cloud stacks when connector env config is partial, invalid, or legacy", () => {
    setEnv({
      ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: "tenant-token-fixture",
      ANDRECOMP_SLACK_MANAGED_SETUP_ENABLED: undefined,
      ANDRECOMP_CLOUD_CONNECTOR_INSTANCE_ID: "stack-andrecomp",
      ANDRECOMP_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY: undefined,
      ANDRECOMP_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY: undefined,
      ANDRECOMP_CLOUD_CONNECTOR_ENVIRONMENT: "production",
    });
    expect(createSlackManagerGrants(minimalStore()).defaultMethod()).toBe("automatic");

    setEnv({
      ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: "tenant-token-fixture",
      ANDRECOMP_SLACK_MANAGED_SETUP_ENABLED: undefined,
      ANDRECOMP_ID_CONNECTOR_INSTANCE_ID: "legacy-stack",
    });
    expect(createSlackManagerGrants(minimalStore()).defaultMethod()).toBe("automatic");

    setEnv({
      ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: "tenant-token-fixture",
      ANDRECOMP_SLACK_MANAGED_SETUP_ENABLED: undefined,
      ANDRECOMP_CLOUD_CONNECTOR_BASE_URL: "https://my.andrecomp.app",
      ANDRECOMP_CLOUD_CONNECTOR_ENVIRONMENT: "production",
      ANDRECOMP_CLOUD_CONNECTOR_INSTANCE_ID: "stack-andrecomp",
      ANDRECOMP_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY: "not-a-valid-ed25519-key",
      ANDRECOMP_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY: "not-a-valid-x25519-key",
    });
    expect(createSlackManagerGrants(minimalStore()).defaultMethod()).toBe("automatic");
  });
});
