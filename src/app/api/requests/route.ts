import { createRequest } from "@/lib/api/handlers";

export function POST(request: Request) {
  return createRequest(request);
}
