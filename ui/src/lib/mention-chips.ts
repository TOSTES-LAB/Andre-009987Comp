import type { CSSProperties } from "react";
import {
  parseAgentMentionHref,
  parseIssueReferenceHref,
  parseProjectMentionHref,
  parseRoutineMentionHref,
  parseSkillMentionHref,
  parseUserMentionHref,
  resolveAgentAppearance,
  type AgentAppearance,
} from "@andrecomp/shared";
import { staticAgentAvatar } from "@/lib/static-agent-avatar";
import { hexToRgb, pickTextColorForPillBg } from "./color-contrast";

export type ParsedMentionChip =
  | {
      kind: "agent";
      agentId: string;
      icon: string | null;
      appearance?: AgentAppearance | null;
    }
  | {
      kind: "issue";
      identifier: string;
    }
  | {
      kind: "project";
      projectId: string;
      color: string | null;
    }
  | {
      kind: "user";
      userId: string;
    }
  | {
      kind: "skill";
      skillId: string;
      slug: string | null;
    }
  | {
      kind: "routine";
      routineId: string;
    };

export function parseMentionChipHref(href: string): ParsedMentionChip | null {
  if (/^https?:\/\//i.test(href.trim())) {
    return null;
  }

  const issue = parseIssueReferenceHref(href);
  if (issue) {
    return {
      kind: "issue",
      identifier: issue.identifier,
    };
  }

  const agent = parseAgentMentionHref(href);
  if (agent) {
    return {
      kind: "agent",
      agentId: agent.agentId,
      icon: agent.icon,
    };
  }

  const project = parseProjectMentionHref(href);
  if (project) {
    return {
      kind: "project",
      projectId: project.projectId,
      color: project.color,
    };
  }

  const user = parseUserMentionHref(href);
  if (user) {
    return {
      kind: "user",
      userId: user.userId,
    };
  }

  const skill = parseSkillMentionHref(href);
  if (skill) {
    return {
      kind: "skill",
      skillId: skill.skillId,
      slug: skill.slug,
    };
  }

  const routine = parseRoutineMentionHref(href);
  if (routine) {
    return {
      kind: "routine",
      routineId: routine.routineId,
    };
  }

  return null;
}

export function mentionChipInlineStyle(mention: ParsedMentionChip): CSSProperties | undefined {
  const style: CSSProperties & Record<string, string> = {};

  if (mention.kind === "project" && mention.color) {
    const projectStyle = projectMentionColors(mention.color);
    Object.assign(style, projectStyle);
    style["--andrecomp-mention-project-color"] = mention.color;
  }

  if (mention.kind === "agent") {
    const appearance = resolveAgentAppearance(mention.appearance, mention.agentId);
    const { src, transform } = staticAgentAvatar(appearance, 16, 2);
    style["--andrecomp-mention-avatar-image"] = `url("${src}")`;
    if (transform) style["--andrecomp-mention-avatar-transform"] = transform;
  }

  return Object.keys(style).length > 0 ? (style as CSSProperties) : undefined;
}

// Compare the resolved decoration, including avatar and project colors. A
// repeated contenteditable write can invalidate layout for the entire editor.
const decorations = new WeakMap<HTMLElement, string>();

export function applyMentionChipDecoration(element: HTMLElement, mention: ParsedMentionChip) {
  const style = mentionChipInlineStyle(mention);
  const signature = JSON.stringify([mention.kind, style]);
  if (decorations.get(element) === signature &&
      element.dataset.mentionKind === mention.kind &&
      element.getAttribute("contenteditable") === "false" &&
      element.classList.contains("andrecomp-mention-chip")) return;
  clearMentionChipDecoration(element);
  decorations.set(element, signature);
  element.dataset.mentionKind = mention.kind;
  element.setAttribute("contenteditable", "false");
  element.classList.add("andrecomp-mention-chip", `andrecomp-mention-chip--${mention.kind}`);
  if (mention.kind === "project") {
    element.classList.add("andrecomp-project-mention-chip");
    // In the composer the project color belongs only to the dot.
    if (mention.color) element.style.setProperty("--andrecomp-mention-project-color", mention.color);
    return;
  }

  if (!style) return;
  for (const [key, value] of Object.entries(style)) {
    if (typeof value === "string") {
      if (key.startsWith("--")) {
        element.style.setProperty(key, value);
      } else {
        (element.style as CSSStyleDeclaration & Record<string, string>)[key] = value;
      }
    }
  }
}

export function clearMentionChipDecoration(element: HTMLElement) {
  decorations.delete(element);
  delete element.dataset.mentionKind;
  element.classList.remove(
    "andrecomp-mention-chip",
    "andrecomp-mention-chip--agent",
    "andrecomp-mention-chip--issue",
    "andrecomp-mention-chip--project",
    "andrecomp-mention-chip--routine",
    "andrecomp-mention-chip--user",
    "andrecomp-mention-chip--skill",
    "andrecomp-project-mention-chip",
  );
  element.removeAttribute("contenteditable");
  element.style.removeProperty("border-color");
  element.style.removeProperty("background-color");
  element.style.removeProperty("color");
  element.style.removeProperty("--andrecomp-mention-project-color");
  element.style.removeProperty("--andrecomp-mention-icon-mask");
  element.style.removeProperty("--andrecomp-mention-avatar-image");
  element.style.removeProperty("--andrecomp-mention-avatar-transform");
}

function projectMentionColors(color: string): Pick<CSSProperties, "borderColor" | "backgroundColor" | "color"> {
  const rgb = hexToRgb(color);
  if (!rgb) return {};
  return {
    borderColor: color,
    backgroundColor: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.22)`,
    color: pickTextColorForPillBg(color),
  };
}
