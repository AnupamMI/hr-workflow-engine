import { formatDuration, diffMs, type AppState } from "@/lib/engine";
import { toast } from "./Toaster";

/** Tell the user, in plain words, what the engine just did with their request. */
export function announceOutcome(state: AppState, requestId: string): void {
  const r = state.requests.find((x) => x.id === requestId);
  if (!r) return;
  if (r.status === "completed") {
    toast({
      tone: "success",
      title: r.humanTouched ? "Completed" : "Done automatically — no human needed",
      body: `${r.id} passed every rule and finished in ${formatDuration(diffMs(r.submittedAt, r.completedAt!))}.`,
    });
  } else if (r.status === "rejected") {
    toast({ tone: "error", title: "Declined automatically", body: r.timeline.at(-1)?.note.replace(/^Automatically declined: /, "") });
  } else if (r.status === "pending_hr") {
    toast({ tone: "warning", title: "Sent to HR for a decision", body: r.exceptionReasons.join(" ") });
  }
}
