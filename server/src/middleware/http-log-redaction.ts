import { isCredentialNamedKey } from "../credential-names.js";

export const HTTP_LOG_REDACT_PATHS = [
  "req.headers.authorization",
  'req.headers["x-andrecomp-source-run-token"]',
  "res.headers.location",
  'req.headers["proxy-authorization"]',
  "req.headers.cookie",
  // "set-cookie" is normally a response header; keep the request-side
  // path as defensive coverage in case a proxy forwards it inbound.
  'req.headers["set-cookie"]',
  'res.headers["set-cookie"]',
  // Credential- and session-paired headers with no debugging value.
  'req.headers["x-csrf-token"]',
  'req.headers["x-xsrf-token"]',
  'req.headers["x-api-key"]',
  // The local board page's operator token grants board access.
  'req.headers["x-andrecomp-local-operator"]',
  // Cloud proxy credentials and signed assertions authorize tenant access.
  'req.headers["x-andrecomp-cloud-tenant-token"]',
  'req.headers["x-andrecomp-cloud-tenant-stack-token"]',
  'req.headers["x-andrecomp-cloud-session-id"]',
  'req.headers["x-andrecomp-cloud-runtime-identity"]',
  'req.headers["x-andrecomp-cloud-control"]',
  'req.headers["x-andrecomp-cloud-inspection"]',
  // Runtime GitHub capabilities authorize credential acquisition for a live run.
  'req.headers["x-andrecomp-github-capability"]',
  'req.headers["x-andrecomp-runner-scope-token"]',
  'req.headers["x-andrecomp-tool-gateway-token"]',
  'req.headers["x-andrecomp-claim-token"]',
  // Telegram's optional webhook verification header is a reusable bearer
  // secret sent on every provider callback.
  'req.headers["x-telegram-bot-api-secret-token"]',
  // The structured failure logger adds a sanitized request-body copy under
  // `reqBody`. Keep the standard connector credential envelope covered again
  // at the final serialization boundary in case a future custom serializer
  // bypasses the recursive redactor.
  "reqBody.credentials",
  // The app-connect/reconnect body groups every provider credential under
  // `credentialValues`: a map of provider config paths
  // (`credentials.authorization`, `headers.X-Api-Key`) to the secret string for
  // each. The key names are chosen by the caller, so no fixed list of leaf
  // names can cover them. Redact the whole envelope instead.
  "reqBody.credentialValues",
  "reqBody.browserCode",
  "reqBody.redirectUrl",
  "errorContext.details.credentials",
] as const;

export const REDACTED_HEADER_VALUE = "[Redacted]";

export function isCredentialHeaderName(name: string): boolean {
  return isCredentialNamedKey(name);
}

export function redactCredentialHeaders(
  headers: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [
      name,
      value !== undefined && isCredentialHeaderName(name) ? REDACTED_HEADER_VALUE : value,
    ]),
  );
}
