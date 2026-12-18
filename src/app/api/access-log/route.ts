import { connection } from "next/server";
import { DEMO_READ_KEY } from "@/lib/api/keys";
import { accessLog, keyEquals } from "@/lib/api/secure";

// Who used the Sheets feed and the MCP server on this server instance (memory only): metadata, never data.
export async function GET(request: Request) {
  await connection();
  const key = new URL(request.url).searchParams.get("key");
  if (!keyEquals(key, process.env.PRAVAH_READ_KEY || DEMO_READ_KEY)) return Response.json({ error: "A valid read-only key is needed." }, { status: 401 });
  return Response.json({ entries: accessLog(), note: "Memory only, this server instance, newest first. Metadata only." }, { headers: { "cache-control": "no-store" } });
}
