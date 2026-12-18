import { connection } from "next/server";
import { tidyProcessText } from "@/lib/process/tidy";

/** Optional LLM wording tidy-up for "Describe a process". With LLM_PROVIDER=none (default) the text comes back unchanged. */
export async function POST(request: Request) {
  await connection();
  let text = "";
  try {
    const body = (await request.json()) as { text?: unknown };
    text = typeof body.text === "string" ? body.text : "";
  } catch {
    return Response.json({ error: "Send JSON: { \"text\": \"...\" }" }, { status: 400 });
  }
  if (!text.trim()) return Response.json({ error: "text is required" }, { status: 400 });
  return Response.json(await tidyProcessText(text));
}
