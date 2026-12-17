import { connection } from "next/server";
import { health } from "@/lib/api/handlers";

export async function GET() {
  await connection(); // answer per request, never prerendered
  return health();
}
