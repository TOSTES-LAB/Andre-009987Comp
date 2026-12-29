/**
 * Web Storage keys that describe this device, not an account: display
 * preferences, consent, a sign-in in progress and cross-tab coordination.
 * Sign-out and an account switch keep them and clear every other key
 * (`account-browser-data.ts`).
 *
 * Each owner module reads its key from here instead of writing the literal,
 * so a rename here is a rename everywhere. A key that is not listed is treated
 * as account data. Keys ending in a separator are prefixes.
 */
export const DEVICE_STORAGE_KEYS = {
  // Kept across sign-in so an invite opened while signed out can be accepted.
  pendingInviteToken: "andrecomp:pending-invite-token",
  cloudSignInAttempt: "andrecomp.cloud-sign-in-attempt",
  chunkLoadReloadAt: "andrecomp:chunk-load-reload-at",
  chunkLoadReloadAttempts: "andrecomp:chunk-load-reload-attempts",
  sharedPollPrefix: "andrecomp:shared-poll:",
  legacyUi: "andrecomp.legacy-ui",
  experimentalDecChatLayout: "andrecomp.experimental-dec-chat-layout",
  experimentalMinichat: "andrecomp.experimental-minichat",
  experimentalProjectBasedChats: "andrecomp.experimental-project-based-chats",
  theme: "andrecomp.theme",
  analyticsConsent: "andrecomp.analyticsConsent",
  // This browser's sign-in to a local board as the operator of this computer.
  localOperatorToken: "andrecomp.localOperatorToken",
  sidebarWidth: "andrecomp.sidebar.width",
  coordinatorSidebarWidth: "andrecomp.coordinator.sidebar-width",
  panelVisible: "andrecomp:panel-visible",
  skillFolderRailWidth: "andrecomp.skills.folderRail.width",
  recordDetailDrawerWidth: "andrecomp.records.detailDrawer.width",
  artifactsLayout: "andrecomp.artifacts.layout",
  diffLineWrap: "andrecomp.diff-line-wrap",
  skillStudioPaneSizes: "skillStudio.paneSizes",
  taskDetailPropertiesPaneWidth: "taskChatRedesign.taskDetailPropertiesPaneWidth",
  designSandbox: "andrecomp.design-proposals.sandbox",
  designSandboxSidebarWidth: "andrecomp.design-proposals.sandbox.sidebar-width",
  designSidebarWidth: "andrecomp.design-proposal.sidebar-width",
  designPropertiesPaneWidth: "andrecomp.design-proposal.properties-pane-width",
  outageSimulator: "andrecompSimulateOutage",
  selectionDebug: "andrecompDebugSelection",
} as const;
