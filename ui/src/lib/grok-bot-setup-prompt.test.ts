import { expect, it } from "vitest";
import { GROK_BOT_AGENT_TOOL_GUIDANCE } from "@andrecomp/shared";
import { buildGrokRoutinePrompt, GROK_BOT_REFRESH_TOOLS_PROMPT } from "./grok-bot-setup-prompt";

it("updates the saved routine to use the current offer and completion contract", () => {
  const prompt = buildGrokRoutinePrompt("binding-fixture", "Grok fixture");

  expect(prompt).toContain('require bindingId "binding-fixture"');
  expect(prompt).toContain("set includeAssignment to true");
  expect(prompt).toContain("Stop if offerAvailable is false");
  expect(prompt).toContain("On older servers");
  expect(prompt).toContain("andrecomp_grok_accept before working");
  expect(prompt).toContain("Use the current assignment’s completionInstructions, even if older routine wording differs.");
  expect(prompt).not.toContain("then pass that same report to andrecomp_grok_finish");
});

it("gives the existing Bot a bounded inbox check and a separate receipt path", () => {
  const prompt = buildGrokRoutinePrompt("binding-fixture", "Grok fixture");

  expect(prompt).toContain("For a short self-contained reply, check andrecomp_grok_inbox once just before reporting.");
  expect(prompt).toContain("Continue paging only when the page contains 50 items and nextCursor advances.");
  expect(prompt).toContain("unread follow_up for this assignment");
  expect(prompt).toContain("poll andrecomp_grok_operation_status with the same assignmentId and requestId");
  expect(prompt).toContain('For kind "authority_revoked", stop Andrecomp work');
  expect(prompt).toContain(`${GROK_BOT_AGENT_TOOL_GUIDANCE}\n\nWhen the accepted receipt for a verified direct chat supplies both feedback and completionInstructions, follow those for a self-contained reply in place of the separate inbox and finish steps.`);
  expect(prompt).toContain("Use the usual steps above for other work and receipts without both fields.");
});

it("routes idle requests directly and reserves Runner intake for delegated execution", () => {
  const prompt = buildGrokRoutinePrompt("binding-fixture", "Grok fixture");

  expect(prompt).toContain("andrecomp_grok_get_task");
  expect(prompt).toContain("andrecomp_grok_create_task");
  expect(prompt).toContain("andrecomp_grok_comment_task");
  expect(prompt).toContain("andrecomp_grok_update_task");
  expect(prompt).not.toContain("When I ask you to track new work in Andrecomp while idle");
  expect(prompt).toContain("andrecomp_grok_request_turn");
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
