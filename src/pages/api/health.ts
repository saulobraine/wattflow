import type { NextApiRequest, NextApiResponse } from "next";
import { ecoFlowStatusTracker } from "../../infrastructure/services/EcoFlowStatusTracker";

export default function healthHandler(
  _request: NextApiRequest,
  response: NextApiResponse
): void {
  response.status(200).json({
    status: "healthy",
    timestamp: Date.now(),
    // Último handshake real com a EcoFlow; null até a primeira medição.
    ecoFlow: ecoFlowStatusTracker.getStatus(),
  });
}