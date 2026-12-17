import { formatDuration, diffMs, type AppState } from "@/lib/engine";
import { toast } from "./Toaster";

/** Tell the user, in plain words, what the engine just did with their request. */
export function announceOutcome(state: AppState, requestId: string): void {
  const r = state.requests.find((x) => x.id === requestId);
  if (!r) return;
  if (r.status === "approved") {
    toast({
      tone: "success",
      title: "Approved automatically — no manager needed",
      body: `${r.id} passed every rule. Next task: ${r.assignee?.name ?? "HR"} records it (balance + notify).`,
    });
  } else if (r.status === "completed") {
    toast({
      tone: "success",
      title: r.humanTouched ? "Completed" : "Done automatically — no human needed",
      body: `${r.id} passed every rule and finished in ${formatDuration(diffMs(r.submittedAt, r.completedAt!))}.`,
    });
  } else if (r.status === "rejected") {
    toast({ tone: "error", title: "Rejected automatically", body: r.timeline.at(-1)?.note.replace(/^Automatically rejected: /, "") });
  } else if (r.status === "pending_approval") {
    toast({ tone: "warning", title: `Pending Approval — sent to ${r.assignee?.name ?? "an approver"}`, body: r.exceptionReasons.join(" ") });
  }
}
