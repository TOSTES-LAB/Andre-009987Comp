import type { LinuxProcessStartOptions } from "@andrecomp/andrecomp-runner";

export type { LinuxProcessStartOptions };

type LinuxProcessStartModule = Pick<
  typeof import("@andrecomp/andrecomp-runner"),
  "readLinuxProcessStartedAt"
>;
const sourceUrl = new URL(
  "../../../../../packages/andrecomp-runner/src/live/linux-process-start.ts",
  import.meta.url,
);
const linuxProcessStart = (await import(sourceUrl.href)) as LinuxProcessStartModule;

export const readLinuxProcessStartedAt = linuxProcessStart.readLinuxProcessStartedAt;
