import { connection } from "next/server";
import { providerName } from "@/lib/llm/provider";

/** Which optional LLM is set up (Platform console). Never returns keys or URLs. */
export async function GET() {
  await connection(); // read the environment per request, never at build time
  const provider = providerName();
  const model = provider === "groq" ? (process.env.GROQ_MODEL ?? "llama-3.1-8b-instant") : provider === "local" ? (process.env.LLM_LOCAL_MODEL ?? "local") : null;
  const configured = provider === "none" ? true : provider === "groq" ? Boolean(process.env.GROQ_API_KEY) : Boolean(process.env.LLM_LOCAL_URL);
  return Response.json({ provider, model, configured }, { headers: { "cache-control": "no-store" } });
}
