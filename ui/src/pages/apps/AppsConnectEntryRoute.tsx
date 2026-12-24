import type { ToolConnectionCredentialSource } from "@andrecomp/shared";
import { Navigate, useLocation } from "@/lib/router";
import { useChatConnectorsEnabled } from "@/hooks/useChatConnectorsEnabled";
import { canEnterAppsConnect } from "./app-connect-policy";
import { AppsConnect } from "./AppsConnect";

export function AppsConnectEntryRoute({
  credentialSource = "andrecomp_vault",
}: {
  credentialSource?: ToolConnectionCredentialSource;
} = {}) {
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const { enabled: chatConnectorsEnabled, microsoftTeamsBotEnabled } = useChatConnectorsEnabled();
  return canEnterAppsConnect(searchParams, { chatConnectorsEnabled, microsoftTeamsBotEnabled })
    ? <AppsConnect credentialSource={credentialSource} />
    : <Navigate to="/apps" replace />;
}
