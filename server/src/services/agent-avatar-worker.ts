import { parentPort } from "node:worker_threads";
import sharp from "sharp";
import { renderAgentSvg } from "@andrecomp/shared/cliplab/static";
import { ANDRECOMP_DARK_AVATAR_BACKGROUND } from "@andrecomp/shared";
import type { AgentAvatarRequest } from "./agent-avatars.js";

parentPort!.on("message", async (request: AgentAvatarRequest) => {
  try {
    const svg = renderAgentSvg(request.appearance, request.size, request.scale, request.pose, request.muted, request.view);
    const image = sharp(Buffer.from(svg));
    if (request.background === "andrecomp-dark") image.flatten({ background: ANDRECOMP_DARK_AVATAR_BACKGROUND });
    const png = await image.png({ compressionLevel: 2, adaptiveFiltering: false }).toBuffer();
    parentPort!.postMessage({ png });
  } catch (error) {
    parentPort!.postMessage({ error: error instanceof Error ? error.message : "Avatar rendering failed" });
  }
});
