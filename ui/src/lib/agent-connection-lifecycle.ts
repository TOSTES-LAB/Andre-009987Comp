import type { AgentLifecycleState } from "@andrecomp/shared";

const unavailable = "Connection setup is unavailable. Refresh to check this agent’s status.";

const guidance: Record<AgentLifecycleState, string> = {
  pending_approval: "Waiting for an administrator to approve this hire. Setup can continue after approval.",
  preparing: unavailable,
  verifying: unavailable,
  ready: unavailable,
  pausing: "Andrecomp is pausing this agent. After it pauses, resume it to continue setup.",
  paused: "Resume this agent in Andrecomp to continue setup.",
  resuming: "Andrecomp is resuming this agent. Refresh to check when setup can continue.",
  terminating: "Andrecomp is terminating this agent. Wait for cleanup to finish before inviting a new agent.",
  cleaning_up: "Andrecomp is cleaning up this agent after termination. Wait for cleanup to finish before inviting a new agent.",
  terminated: "This agent has been terminated. Invite a new agent to set up a connection.",
  rejected: "This agent’s hire was rejected. Invite a new agent to set up a connection.",
};

export function connectionLifecycleBlock(connection?: {
  agentLifecycleState: AgentLifecycleState;
  canConfigureConnection: boolean;
}) {
  return connection?.canConfigureConnection === false ? connection.agentLifecycleState ?? "ready" : undefined;
}

export function agentConnectionLifecycleGuidance(state: AgentLifecycleState) {
  return guidance[state] ?? unavailable;
}
