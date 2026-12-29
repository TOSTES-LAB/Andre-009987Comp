import { INSTANCE_STORAGE_PROVIDERS, type InstanceStorageProvider, type AndrecompConfig } from "@andrecomp/shared";
import { readConfigFile } from "../config-file.js";
import { resolveDefaultStorageDir, resolveHomeAwarePath } from "../home-paths.js";

export interface StorageConfig {
  storageProvider: InstanceStorageProvider;
  storageLocalDiskBaseDir: string;
  storageS3Bucket: string;
  storageS3Region: string;
  storageS3Endpoint: string | undefined;
  storageS3Prefix: string;
  storageS3ForcePathStyle: boolean;
}

export function loadStorageConfig(
  fileConfig: AndrecompConfig | null = readConfigFile(),
  env: NodeJS.ProcessEnv = process.env,
): StorageConfig {
  const storage = fileConfig?.storage;
  const selected = env.ANDRECOMP_STORAGE_PROVIDER;
  const provider =
    selected && INSTANCE_STORAGE_PROVIDERS.includes(selected as InstanceStorageProvider)
      ? (selected as InstanceStorageProvider)
      : null;
  return {
    storageProvider: provider ?? storage?.provider ?? "local_disk",
    storageLocalDiskBaseDir: resolveHomeAwarePath(
      env.ANDRECOMP_STORAGE_LOCAL_DIR ?? storage?.localDisk?.baseDir ?? resolveDefaultStorageDir(),
    ),
    storageS3Bucket: env.ANDRECOMP_STORAGE_S3_BUCKET ?? storage?.s3?.bucket ?? "andrecomp",
    storageS3Region: env.ANDRECOMP_STORAGE_S3_REGION ?? storage?.s3?.region ?? "us-east-1",
    storageS3Endpoint: env.ANDRECOMP_STORAGE_S3_ENDPOINT ?? storage?.s3?.endpoint ?? undefined,
    storageS3Prefix: env.ANDRECOMP_STORAGE_S3_PREFIX ?? storage?.s3?.prefix ?? "",
    storageS3ForcePathStyle:
      env.ANDRECOMP_STORAGE_S3_FORCE_PATH_STYLE !== undefined
        ? env.ANDRECOMP_STORAGE_S3_FORCE_PATH_STYLE === "true"
        : (storage?.s3?.forcePathStyle ?? false),
  };
}
