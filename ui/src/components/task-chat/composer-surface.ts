import { cn } from "@/lib/utils";

export function taskChatComposerPaddingClass(mobile: boolean, compact = false) {
  if (compact) return "px-2.5 py-2";
  return mobile ? "p-3" : "p-(--sz-18px)";
}

export function taskChatComposerSurfaceClasses(mobile: boolean, streamlined: boolean, compact = false) {
  return cn(
    streamlined
      ? "andrecomp-task-chat-composer rounded-(--radius-task-composer) border border-border bg-card shadow-(--shadow-task-composer) dark:border-0 dark:bg-muted dark:shadow-none"
      : "andrecomp-task-chat-composer rounded-xl bg-card",
    taskChatComposerPaddingClass(mobile, compact),
  );
}
