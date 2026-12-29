import { expect, it } from "vitest";
import { buildGrokAccessPrompt, buildGrokRoutinePrompt, GROK_BOT_REFRESH_TOOLS_PROMPT } from "./grok-bot-setup-prompt";

it("acknowledges a scoped wake before reading or working on any offer", () => {
  const prompt = buildGrokRoutinePrompt("binding-fixture", "Grok fixture");

  expect(prompt).toContain('require schema "andrecomp.external_bot_wake.v1" and bindingId "binding-fixture"');
  expect(prompt).toMatch(/andrecomp_grok_ack_wake.*correlationId, bindingId and bindingGeneration.*andrecomp_grok_read/s);
  expect(prompt).toMatch(/"verify", echo challenge and stop.*"authority_revoked", check the inbox.*submit no late results/);
  expect(prompt).toMatch(/includeAssignment to true.*offerAvailable is false.*only assignmentId.*neither offer field/s);
  expect(prompt).toMatch(/completionInstructions.*directChatReply.*andrecomp_grok_accept_and_reply/s);
});

it("uses inline feedback before falling back to history and checks receipts only when needed", () => {
  const prompt = buildGrokRoutinePrompt("binding-fixture", "Grok fixture");

  expect(prompt).toMatch(/inline correction.*missing feedback.*get_task_history once/);
  expect(prompt).toMatch(/nextCursor.*arguments\.feedbackCursor.*feedbackReceipt.*Remove feedbackCursor/);
  expect(prompt).toMatch(/andrecomp_grok_operation_status only for pending operations or lost responses.*original request IDs/);
  expect(prompt).toMatch(/leaves feedback checks to you.*andrecomp_grok_inbox.*50 items and nextCursor advances/);
});

it("keeps idle task and managed intake guidance in connection setup", () => {
  const routinePrompt = buildGrokRoutinePrompt("binding-fixture", "Grok fixture");
  const accessPrompt = buildGrokAccessPrompt("https://example.test/mcp/runner", "Grok fixture");

  for (const tool of ["get_task", "create_task", "comment_task", "update_task"]) {
    expect(accessPrompt).toContain(`andrecomp_grok_${tool}`);
    expect(routinePrompt).not.toContain(`andrecomp_grok_${tool}`);
  }
  expect(accessPrompt).toMatch(/andrecomp_grok_request_turn.*already assigned.*andrecomp_grok_request_work.*same request ID and arguments/);
  expect(routinePrompt).not.toContain("andrecomp_grok_request_turn");
  expect(routinePrompt).not.toContain("andrecomp_grok_request_work");
});

it("checks the saved tools before requesting a single refresh and keeps discovery read-only", () => {
  const prompt = GROK_BOT_REFRESH_TOOLS_PROMPT;

  expect(prompt).toMatch(/andrecomp_grok_get_task.*andrecomp_grok_create_task.*status.*backlog.*todo.*If any tool or status option is missing or cannot be confirmed.*all installed MCP servers.*RestartMcpServers once/s);
  expect(prompt).toContain("existing Andrecomp connection");
  expect(prompt).toContain("andrecomp_grok_search_tasks");
  expect(prompt).toContain("andrecomp_grok_create_task");
  expect(prompt).toContain("andrecomp_grok_comment_task");
  expect(prompt).toContain("andrecomp_grok_update_task");
  expect(prompt).toMatch(/Do not call any task tool.*andrecomp_grok_request_turn.*assignment.*tool from another app/s);
  expect(prompt).toContain("use those direct tools by default");
});
