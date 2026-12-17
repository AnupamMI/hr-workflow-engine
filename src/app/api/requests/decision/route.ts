import { decideRequest } from "@/lib/api/handlers";

export function POST(request: Request) {
  return decideRequest(request);
}
