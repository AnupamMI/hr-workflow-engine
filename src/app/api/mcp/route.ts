import { connection } from "next/server";
import { mcpHandler } from "@/lib/api/mcp";

// MCP server (streamable HTTP, stateless, read-only). See README → "MCP server".
async function handle(request: Request) {
  await connection();
  return mcpHandler(request);
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
