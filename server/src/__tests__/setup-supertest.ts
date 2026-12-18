import fs from "node:fs";
import { createIsolatedTestHome } from "./helpers/isolated-test-home.js";
import { beforeEach } from "vitest";
import { markServerEnvironment } from "@andrecomp/adapter-utils/remote-command-environment";
import os from "node:os";
import path from "node:path";

// Keep the original home available only for read-only host port-lease checks.
process.env.ANDRECOMP_TEST_HOST_HOME ??= process.env.ANDRECOMP_HOME?.trim() || path.join(os.homedir(), ".andrecomp");

// Receipt-spool recovery must never scan a developer's instance during tests.
const { home: andrecompTestHome, cleanup: cleanupAndrecompTestHome } = createIsolatedTestHome();
process.env.ANDRECOMP_HOME = andrecompTestHome;
process.env.ANDRECOMP_CONFIG = path.join(andrecompTestHome, "config.json");
process.env.ANDRECOMP_INSTANCE_ID = `vt-${process.pid}`;
// Setup-file afterAll hooks run before suites drain asynchronous heartbeats.
// Cleanup at worker exit, after all suite teardown, avoids deleting live state.
process.once("exit", cleanupAndrecompTestHome);
markServerEnvironment();

if (!process.env.CODEX_HOME) {
  const codexHome = fs.mkdtempSync(path.join(os.tmpdir(), "andrecomp-vitest-codex-home-"));
  fs.writeFileSync(path.join(codexHome, "auth.json"), '{"OPENAI_API_KEY":"sk-vitest"}\n', { mode: 0o600 });
  process.env.CODEX_HOME = codexHome;
}

// The automatic Tailscale HTTPS default (PAP-17158) probes for a real host
// broker socket, so leaving it enabled would make every test that starts a
// service named `andrecomp-dev` behave differently on a broker-capable host
// than on CI. Tests that exercise the default opt in explicitly.
if (!process.env.ANDRECOMP_MANAGED_RUNTIME_HTTPS) {
  process.env.ANDRECOMP_MANAGED_RUNTIME_HTTPS = "off";
}

beforeEach(async () => {
  const { invalidateInstanceSettingsCache } = await import("../services/instance-settings-cache.js");
  invalidateInstanceSettingsCache();
});
