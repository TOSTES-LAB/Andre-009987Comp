import type { QueryClient } from "@tanstack/react-query";
import { readPageContentGates } from "./page-content-gates";

export const ANDRECOMP_PAGE_READINESS_GLOBAL = "__ANDRECOMP_PAGE_READINESS__";
export const ANDRECOMP_PAGE_READINESS_EVENT = "andrecomp:page-readiness-bridge";

export interface AndrecompPageReadinessGateSnapshot {
  blockingCount: number;
  contentCount: number;
  pendingContentCount: number;
  lastContentReadyAt: number | null;
}

export type AndrecompRouterNavigationType = "PUSH" | "POP" | "REPLACE";

export interface AndrecompPageReadinessNavigationEvent {
  pathname: string;
  search: string;
  navigationType: AndrecompRouterNavigationType;
}

export interface AndrecompPageReadinessBridge {
  version: 1;
  readGates(): AndrecompPageReadinessGateSnapshot;
  hasPendingPrimaryData(): boolean;
  subscribeNavigation(
    listener: (event: AndrecompPageReadinessNavigationEvent) => void,
  ): () => void;
}

export interface AndrecompPageReadinessBridgeHandle {
  bridge: AndrecompPageReadinessBridge;
  notifyNavigation(
    event: AndrecompPageReadinessNavigationEvent,
    dedupeToken?: string,
  ): void;
  uninstall(): void;
}

type BridgeHostWindow = EventTarget & Record<string, unknown>;

interface SharedBridgeRecord {
  leases: number;
  queryClient: QueryClient;
  listeners: Set<(event: AndrecompPageReadinessNavigationEvent) => void>;
  lastDedupeToken: string | null;
  bridge: AndrecompPageReadinessBridge;
}

const sharedRecords = new WeakMap<object, SharedBridgeRecord>();

function dispatchBridgeEvent(target: BridgeHostWindow | null, installed: boolean): void {
  if (!target || typeof target.dispatchEvent !== "function" || typeof CustomEvent !== "function") {
    return;
  }
  try {
    target.dispatchEvent(
      new CustomEvent(ANDRECOMP_PAGE_READINESS_EVENT, {
        detail: { installed },
      }),
    );
  } catch {
    void 0;
  }
}

function createBridgeRecord(queryClient: QueryClient): SharedBridgeRecord {
  const listeners = new Set<(event: AndrecompPageReadinessNavigationEvent) => void>();
  const record: SharedBridgeRecord = {
    leases: 1,
    queryClient,
    listeners,
    lastDedupeToken: null,
    bridge: {
      version: 1,
      readGates(): AndrecompPageReadinessGateSnapshot {
        return readPageContentGates();
      },
      hasPendingPrimaryData(): boolean {
        return (
          record.queryClient.isFetching({
            predicate: (query) => query.state.data === undefined,
          }) > 0
        );
      },
      subscribeNavigation(
        listener: (event: AndrecompPageReadinessNavigationEvent) => void,
      ): () => void {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
  };
  return record;
}

export function installPageReadinessBridge(
  queryClient: QueryClient,
  targetWindow: Window | EventTarget | null | undefined =
    typeof window !== "undefined" ? window : null,
): AndrecompPageReadinessBridgeHandle {
  const host = (targetWindow ?? null) as BridgeHostWindow | null;
  const existing = host ? sharedRecords.get(host) : undefined;
  let record: SharedBridgeRecord;

  if (host && existing && host[ANDRECOMP_PAGE_READINESS_GLOBAL] === existing.bridge) {
    record = existing;
    record.leases += 1;
    record.queryClient = queryClient;
  } else {
    record = createBridgeRecord(queryClient);
    if (host) {
      sharedRecords.set(host, record);
      host[ANDRECOMP_PAGE_READINESS_GLOBAL] = record.bridge;
      dispatchBridgeEvent(host, true);
    }
  }

  let uninstalled = false;

  return {
    bridge: record.bridge,
    notifyNavigation(
      event: AndrecompPageReadinessNavigationEvent,
      dedupeToken?: string,
    ): void {
      if (uninstalled) return;
      if (dedupeToken !== undefined) {
        if (record.leases > 1 && record.lastDedupeToken === dedupeToken) {
          return;
        }
        record.lastDedupeToken = dedupeToken;
      }
      for (const listener of [...record.listeners]) {
        try {
          listener(event);
        } catch {
          void 0;
        }
      }
    },
    uninstall(): void {
      if (uninstalled) return;
      uninstalled = true;
      record.leases -= 1;
      if (record.leases > 0) return;
      record.listeners.clear();
      record.lastDedupeToken = null;
      if (!host) return;
      if (sharedRecords.get(host) === record) {
        sharedRecords.delete(host);
      }
      if (host[ANDRECOMP_PAGE_READINESS_GLOBAL] === record.bridge) {
        delete host[ANDRECOMP_PAGE_READINESS_GLOBAL];
        dispatchBridgeEvent(host, false);
      }
    },
  };
}
