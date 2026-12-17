// Plain-language labels and formatters for the UI.
import { TIME_ZONE, humanDate, type AppState, type HRRequest, type RequestStatus, type RequestType, type TimelineStage } from "@/lib/engine";

export const TYPE_LABELS: Record<RequestType, string> = {
  leave: "Leave",
  document: "Document",
  joiner: "Joiner",
  mover: "Mover",
  leaver: "Leaver",
  query: "HR query",
};

export const STATUS_LABELS: Record<RequestStatus, string> = {
  submitted: "Submitted",
  pending_approval: "Pending Approval",
  approved: "Approved",
  completed: "Completed",
  rejected: "Rejected",
};

export const STAGE_LABELS: Record<TimelineStage, string> = {
  submitted: "Submitted",
  rules_checked: "Auto check",
  auto_completed: "Approved by the rules",
  sent_to_hr: "Sent for approval",
  escalated: "Escalated",
  precedent_approved: "Approved by precedent",
  provisional_approved: "Approved provisionally",
  hr_reviewed: "HR reviewed",
  reversed: "Reversed",
  hr_decided: "Decision made",
  actions_executed: "Actions executed",
  completed: "Completed",
  approved: "HR task created",
  recorded: "HR recording",
  reminder: "Overdue reminder",
  called: "Phone call",
  rejected: "Rejected",
};

export const LEAVE_TYPE_LABELS = { annual: "Annual", sick: "Sick", casual: "Casual" } as const;

export const DOCUMENT_LABELS = {
  experience_letter: "Experience letter",
  salary_certificate: "Salary certificate",
  offer_letter: "Offer letter (copy)",
  relieving_letter: "Relieving letter",
  noc: "No objection certificate",
} as const;

/** One-line description of what a request is about. */
export function requestSummary(state: AppState, r: HRRequest): string {
  const p = r.payload;
  switch (p.kind) {
    case "leave":
      return `${LEAVE_TYPE_LABELS[p.leaveType]} leave · ${dateRange(p.startDate, p.endDate)} · ${p.days} day${p.days === 1 ? "" : "s"}`;
    case "document":
      return DOCUMENT_LABELS[p.documentType];
    case "joiner":
      return `${p.name} joins as ${p.title}`;
    case "mover": {
      const dept = p.newDepartmentId ? state.departments.find((d) => d.id === p.newDepartmentId)?.name : undefined;
      return p.moveType === "promotion" ? `Promotion${p.newTitle ? ` to ${p.newTitle}` : ""}` : `Transfer${dept ? ` to ${dept}` : ""}`;
    }
    case "leaver":
      return `Leaving · last day ${shortDate(p.lastDay)}`;
    case "query":
      // Help-bot tickets carry no message text, and confidential ones don't name the topic in lists.
      if (p.conversationId) return p.confidential ? "Confidential help chat" : `Help chat · ${p.handoff?.intent ?? "question"}`;
      return `"${p.text.length > 70 ? `${p.text.slice(0, 67)}…` : p.text}"`;
  }
}

export function shortDate(iso: string): string {
  return humanDate(iso).replace(/ \d{4}$/, "");
}

export function dateRange(start: string, end: string): string {
  if (start === end) return humanDate(start);
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return `${sameYear ? shortDate(start) : humanDate(start)} – ${humanDate(end)}`;
}

/** "17 Dec, 3:45 pm" in India time (the same zone the rules use). */
export function dateTime(ts: string): string {
  return new Date(ts).toLocaleString("en-IN", { timeZone: TIME_ZONE, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

/** "just now", "5 min ago", "3 h ago", "2 d ago". */
export function timeAgo(ts: string, now = Date.now()): string {
  const s = Math.max(0, (now - new Date(ts).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
