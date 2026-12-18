import { connection } from "next/server";
import { sheetsFeed } from "@/lib/api/sheetsFeed";

// Read-only CSV feed for Google Sheets =IMPORTDATA(...). Only GET is exported, so anything else gets 405.
export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }) {
  await connection(); // answer per request, never prerendered
  const { file } = await params;
  return sheetsFeed(request, file);
}
