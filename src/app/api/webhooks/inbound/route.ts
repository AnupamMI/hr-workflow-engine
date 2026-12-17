import { inboundWebhook } from "@/lib/api/handlers";

export function POST(request: Request) {
  return inboundWebhook(request);
}
