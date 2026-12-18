// Read-only views over what the Onboarding, Learning and Performance agents already store (artifacts + engine
// tasks). No new engine: the pages raise the same board events the agents already listen to.
import type { Artifact } from "@/lib/agents/types";
import type { ChecklistItem, Mcq } from "@/lib/agents/roster/talent";
import type { AppState, ISODate, Task } from "@/lib/engine/types";

const byNewest = (a: Artifact, b: Artifact) => b.ts.localeCompare(a.ts);

// ------------------------------------------------------------------ Onboarding

export interface OnboardingItem extends ChecklistItem {
  task?: Task;
  done: boolean;
  overdue: boolean;
}

export interface OnboardingTracker {
  id: string;
  incidentId: string;
  name: string;
  title?: string;
  startDate: ISODate;
  managerId: string;
  items: OnboardingItem[];
  readiness: number;
  documents: { status: "not_received" | "to_check" | "approved" | "needs_info" | "rejected"; label: string; mismatches: number; artifactId?: string };
  blockers: string[];
}

const DOC_LABEL: Record<OnboardingTracker["documents"]["status"], string> = {
  not_received: "Not received",
  to_check: "HR to check",
  approved: "Approved",
  needs_info: "More information needed",
  rejected: "Rejected",
};

/** One tracker per joiner the Onboarding agent has started, newest first. */
export function onboardingTrackers(state: AppState, today: ISODate): OnboardingTracker[] {
  const arts = state.agentos.artifacts.filter((a) => a.kind === "onboarding").sort(byNewest);
  return arts.map((a) => {
    const hire = a.data.hire as { name: string; managerId: string; startDate: string; title?: string };
    const items: OnboardingItem[] = ((a.data.items as ChecklistItem[]) ?? []).map((it) => {
      const task = state.tasks.find((t) => t.assignee === it.owner && t.title === it.title);
      const done = task?.status === "done";
      return { ...it, task, done, overdue: !done && it.due < today };
    });
    const doc = state.agentos.artifacts.filter((x) => x.kind === "doc_check" && (x.data.name as string) === hire.name).sort(byNewest)[0];
    const mismatches = doc ? ((doc.data.rows as Array<{ match: boolean }>) ?? []).filter((r) => !r.match).length : 0;
    const docStatus: OnboardingTracker["documents"]["status"] = !doc
      ? "not_received"
      : doc.status === "approved"
        ? "approved"
        : doc.status === "rejected"
          ? "rejected"
          : doc.status === "needs_info"
            ? "needs_info"
            : "to_check";
    const blockers = [
      ...items.filter((i) => i.overdue).map((i) => `Overdue: ${i.title} (${i.ownerLabel})`),
      ...(mismatches ? [`Documents: ${mismatches} field(s) don't match`] : []),
      ...(docStatus === "not_received" && hire.startDate <= addDaysLocal(today, 5) ? ["Documents not received and the start date is within 5 days"] : []),
    ];
    const doneCount = items.filter((i) => i.done).length + (docStatus === "approved" ? 1 : 0);
    const total = items.length + 1; // the document check counts as one step
    return {
      id: a.id,
      incidentId: a.incidentId,
      name: hire.name,
      title: hire.title,
      startDate: hire.startDate as ISODate,
      managerId: hire.managerId,
      items,
      readiness: total ? Math.round((doneCount / total) * 100) : 0,
      documents: { status: docStatus, label: DOC_LABEL[docStatus], mismatches, ...(doc ? { artifactId: doc.id } : {}) },
      blockers,
    };
  });
}

function addDaysLocal(d: ISODate, n: number): ISODate {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10) as ISODate;
}

// ------------------------------------------------------------------ Learning

export interface LearningModule {
  id: string;
  incidentId: string;
  title: string;
  summary: string[];
  mcqs: Mcq[];
  assignees: string[];
  progress: Record<string, { correct: number; total: number; passed: boolean }>;
  at: string;
}

export function learningModules(state: AppState): LearningModule[] {
  return state.agentos.artifacts
    .filter((a) => a.kind === "module")
    .sort(byNewest)
    .map((a) => ({
      id: a.id,
      incidentId: a.incidentId,
      title: a.title,
      summary: (a.data.summary as string[]) ?? [],
      mcqs: (a.data.mcqs as Mcq[]) ?? [],
      assignees: (a.data.assignees as string[]) ?? [],
      progress: (a.data.progress as LearningModule["progress"]) ?? {},
      at: a.ts,
    }));
}

/** Modules assigned to this employee. */
export function modulesFor(state: AppState, employeeId: string): LearningModule[] {
  return learningModules(state).filter((m) => m.assignees.includes(employeeId));
}

/** The open "Complete module" task for this employee, if any. */
export function moduleTask(state: AppState, employeeId: string, title: string): Task | undefined {
  return state.tasks.find((t) => t.assignee === employeeId && t.status === "open" && t.title === `Complete module: ${title}`);
}

// ------------------------------------------------------------------ Performance

export interface ReviewSentence {
  text: string;
  evidence: string[];
}

export interface ReviewDraft {
  id: string;
  incidentId: string;
  employeeId: string;
  name: string;
  managerId: string | null;
  cycle: string | null;
  status: NonNullable<Artifact["status"]>;
  sentences: ReviewSentence[];
  evidence: Array<{ id: string; kind: string; date: string; text: string; source: string }>;
  insufficient: boolean;
  flag?: string;
  recommendation: string;
  signOffs: Array<{ label: string; by: string; at: string; comment?: string }>;
  at: string;
}

function toDraft(a: Artifact): ReviewDraft {
  const pipeline = (a.data.pipeline as { recommendation?: string }) ?? {};
  return {
    id: a.id,
    incidentId: a.incidentId,
    employeeId: a.data.employeeId as string,
    name: a.data.name as string,
    managerId: (a.data.managerId as string | null) ?? null,
    cycle: (a.data.cycle as string | null) ?? null,
    status: a.status ?? "draft",
    sentences: (a.data.sentences as ReviewSentence[]) ?? [],
    evidence: (a.data.evidence as ReviewDraft["evidence"]) ?? [],
    insufficient: Boolean(a.data.insufficient),
    flag: a.data.flag as string | undefined,
    recommendation: pipeline.recommendation ?? "",
    signOffs: (a.data.signOffs as ReviewDraft["signOffs"]) ?? [],
    at: a.ts,
  };
}

/** The latest review draft per employee (all of them, or only those this manager signs off). */
export function reviewDrafts(state: AppState, managerId?: string): ReviewDraft[] {
  const latest = new Map<string, ReviewDraft>();
  for (const a of state.agentos.artifacts.filter((x) => x.kind === "review").sort(byNewest)) {
    const d = toDraft(a);
    if (!latest.has(d.employeeId)) latest.set(d.employeeId, d);
  }
  return [...latest.values()].filter((d) => !managerId || d.managerId === managerId).sort((a, b) => a.name.localeCompare(b.name));
}

/** The review cycle name for a date, e.g. "2026-Q4". */
export function cycleName(d: ISODate): string {
  return `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
}
