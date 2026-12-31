import { performance } from "node:perf_hooks";
import { SpanStatusCode, trace, type Span } from "@opentelemetry/api";
import { runParent } from "../../task-run-trace.js";
import { readRemoteConnectionFailure } from "../remote-connection-failure.js";
import { hashMcpTraceId } from "./agent-mcp-timing.js";

export function dotCallbackTracingEnabled(): boolean {
  return Boolean(process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim());
}

export type DotCallbackTrace = {
  runId: string;
  agentId: string;
  deliveryId: string;
  kind: "assignment" | "pickup_reminder";
  attempt: number;
  assignmentCreatedAtMs: number;
  mailboxCreatedAtMs: number;
  deliveryMaterializedAtMs?: number;
  dueAtMs: number;
  claimedAtMs: number;
  claimStartedAt: number;
  hostedAuthorityMs?: number;
};

function elapsedMs(startedAt: number | undefined, endedAt: number | undefined): number | undefined {
  if (startedAt === undefined || endedAt === undefined) return undefined;
  const elapsed = endedAt - startedAt;
  return Number.isFinite(elapsed) && elapsed >= 0 ? Math.round(elapsed * 1000) / 1000 : undefined;
}

export async function traceDotCallback(attempt: DotCallbackTrace, send: () => Promise<Response>): Promise<Response> {
  if (!dotCallbackTracingEnabled()) return send();
  const transportStartedAt = performance.now();
  let span: Span | undefined;
  try {
    span = trace.getTracer("andrecomp.agent-mcp").startSpan("mcp.dot.callback", { attributes: {
      "andrecomp.task.run.run_id": hashMcpTraceId(attempt.runId),
      "andrecomp.mcp.agent_hash": hashMcpTraceId(attempt.agentId),
      "andrecomp.mcp.delivery_hash": hashMcpTraceId(attempt.deliveryId),
      "andrecomp.mcp.delivery_kind": attempt.kind,
      "andrecomp.mcp.delivery_attempt": attempt.attempt,
      "andrecomp.mcp.assignment_to_claim_ms": elapsedMs(attempt.assignmentCreatedAtMs, attempt.claimedAtMs),
      "andrecomp.mcp.mailbox_to_claim_ms": elapsedMs(attempt.mailboxCreatedAtMs, attempt.claimedAtMs),
      "andrecomp.mcp.delivery_to_claim_ms": elapsedMs(attempt.deliveryMaterializedAtMs, attempt.claimedAtMs),
      "andrecomp.mcp.due_to_claim_ms": elapsedMs(attempt.dueAtMs, attempt.claimedAtMs),
      "andrecomp.mcp.claim_to_transport_ms": elapsedMs(attempt.claimStartedAt, transportStartedAt),
      "andrecomp.mcp.hosted_authority_ms": elapsedMs(0, attempt.hostedAuthorityMs),
    } }, runParent(attempt.runId));
  } catch {}
  if (!span) return send();

  try {
    const response = await send();
    const status = response.status;
    const hasStatus = Number.isInteger(status) && status >= 100 && status <= 599;
    const acknowledged = status >= 200 && status < 300;
    try {
      if (hasStatus) span.setAttribute("http.response.status_code", status);
      span.setAttribute("andrecomp.mcp.outcome", acknowledged ? "acknowledged" : hasStatus ? "http_error" : "network_error");
      if (!acknowledged) span.setStatus({ code: SpanStatusCode.ERROR });
    } catch {}
    return response;
  } catch (error) {
    try {
      const deadline = error instanceof Error && (
        error.name === "TimeoutError"
        || (error.name === "AbortError" && error.cause instanceof Error && error.cause.name === "TimeoutError")
      );
      const timeout = deadline || readRemoteConnectionFailure(error) === "connection_timeout";
      span.setAttribute("andrecomp.mcp.outcome", timeout ? "timeout" : "network_error");
      span.setStatus({ code: SpanStatusCode.ERROR });
    } catch {}
    throw error;
  } finally {
    try { span.end(); } catch {}
  }
}
