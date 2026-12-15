import { describe, expect, it } from "vitest";
import {
  cloudTenantServerCallHeaders,
  getCloudStackContext,
  isCloudManagedInstance,
  isCloudStagingInstance,
  type CloudInstanceEnv,
} from "../services/cloud-instance.js";

describe("isCloudManagedInstance", () => {
  it("unifies both prior signals without weakening either restrictive floor", () => {
    const cases: CloudInstanceEnv[] = [
      {},
      { ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: "tenant-token" },
      { ANDRECOMP_MANAGED_CONFIG: "" },
      {
        ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: "tenant-token",
        ANDRECOMP_MANAGED_CONFIG: "managed-document",
      },
    ];

    for (const env of cases) {
      const priorTokenFloor = Boolean(env.ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN?.trim());
      const priorManagedConfigFloor = env.ANDRECOMP_MANAGED_CONFIG !== undefined;
      const canonicalFloor = isCloudManagedInstance(env);

      expect(canonicalFloor).toBe(priorTokenFloor || priorManagedConfigFloor);
      expect(canonicalFloor || !priorTokenFloor).toBe(true);
      expect(canonicalFloor || !priorManagedConfigFloor).toBe(true);
    }
  });

  it("does not treat a blank tenant token alone as a managed signal", () => {
    expect(isCloudManagedInstance({ ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: "   " })).toBe(false);
  });
});

describe("cloudTenantServerCallHeaders", () => {
  it("presents the shared token and, when issued, this workspace's own credential", () => {
    expect(cloudTenantServerCallHeaders({})).toBeNull();
    expect(cloudTenantServerCallHeaders({ ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: "shared" })).toEqual({
      authorization: "Bearer shared",
    });
    expect(cloudTenantServerCallHeaders({
      ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: "shared",
      ANDRECOMP_CLOUD_TENANT_STACK_TOKEN: " own ",
    })).toEqual({ authorization: "Bearer shared", "x-andrecomp-cloud-tenant-stack-token": "own" });
    expect(cloudTenantServerCallHeaders({ ANDRECOMP_CLOUD_TENANT_STACK_TOKEN: "own" })).toEqual({
      authorization: "Bearer own",
      "x-andrecomp-cloud-tenant-stack-token": "own",
    });
  });

  it("treats a per-workspace credential alone as a managed Cloud signal", () => {
    expect(isCloudManagedInstance({ ANDRECOMP_CLOUD_TENANT_STACK_TOKEN: "own" })).toBe(true);
  });
});

describe("isCloudStagingInstance", () => {
  it("requires both a managed instance and a provisioner-owned staging hostname", () => {
    expect(isCloudStagingInstance({
      ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: "tenant-token",
      ANDRECOMP_PRIMARY_HOST: " team.staging.andrecomp.app ",
    })).toBe(true);
    expect(isCloudStagingInstance({
      ANDRECOMP_MANAGED_CONFIG: "managed-document",
      ANDRECOMP_PRIMARY_HOST: "team.staging.andrecomp.app",
    })).toBe(true);
    expect(isCloudStagingInstance({ ANDRECOMP_PRIMARY_HOST: "team.staging.andrecomp.app" })).toBe(false);
  });

  it.each([undefined, "", "team.andrecomp.app", "localhost", "staging.example.com", "team.staging.andrecomp.app.evil.com"])(
    "keeps production restrictions with primary host %s",
    (primaryHost) => {
      expect(isCloudStagingInstance({
        ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: "tenant-token",
        ANDRECOMP_PRIMARY_HOST: primaryHost,
        NODE_ENV: "development",
      })).toBe(false);
    },
  );
});

describe("getCloudStackContext", () => {
  it("returns null outside Andrecomp Cloud even when stray stack metadata exists", () => {
    expect(getCloudStackContext({ ANDRECOMP_STACK_SLUG: "stray-stack" })).toBeNull();
  });

  it("returns normalized provisioner metadata for cloud instances", () => {
    expect(getCloudStackContext({
      ANDRECOMP_CLOUD_TENANT_SERVER_TOKEN: "tenant-token",
      ANDRECOMP_CLOUD_STACK_ID: " stack-1 ",
      ANDRECOMP_STACK_SLUG: " acme ",
      ANDRECOMP_CLOUD_ACCOUNT_GROUP_ID: " account-group-1 ",
      ANDRECOMP_PRIMARY_HOST: " acme.andrecomp.app ",
      ANDRECOMP_CLOUD_API_ORIGIN: " https://app.andrecomp.app ",
    })).toEqual({
      stackId: "stack-1",
      stackSlug: "acme",
      accountGroupId: "account-group-1",
      primaryHost: "acme.andrecomp.app",
      cloudOrigin: "https://app.andrecomp.app",
    });
  });

  it("represents missing managed metadata explicitly without failing health checks", () => {
    expect(getCloudStackContext({ ANDRECOMP_MANAGED_CONFIG: "managed-document" })).toEqual({
      stackId: null,
      stackSlug: null,
      accountGroupId: null,
      primaryHost: null,
      cloudOrigin: null,
    });
  });
});
