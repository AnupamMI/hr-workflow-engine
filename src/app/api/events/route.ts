import { postEvent } from "@/lib/api/handlers";

export function POST(request: Request) {
  return postEvent(request);
}
