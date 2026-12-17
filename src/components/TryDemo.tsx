"use client";
// "Try: approval" / "Try: rejection" — one click submits a leave that needs the manager, then the manager
// approves (or rejects with a comment), and you land on the request to see every status and step.
import { useRouter } from "next/navigation";
import { runDemoScenario } from "@/lib/engine";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch } from "@/lib/store/store";
import { toast } from "./Toaster";
import { Button } from "./ui";

export function TryDemo({ className }: { className?: string }) {
  const { me, ctx, state } = useCurrent();
  const router = useRouter();
  const manager = me.managerId ? state.employees.find((e) => e.id === me.managerId) : undefined;
  const run = (decision: "approve" | "reject") => {
    try {
      const { requestId } = dispatch((s) => runDemoScenario(s, me.id, decision, { ...ctx(), actor: { type: "employee", id: me.id, name: me.name } }));
      toast({
        tone: decision === "approve" ? "success" : "warning",
        title: decision === "approve" ? `${manager?.name ?? "The manager"} approved ${requestId}` : `${manager?.name ?? "The manager"} rejected ${requestId}`,
        body: decision === "approve" ? "Next task: HR records it (balance + notify)." : "With a comment saying why — see the activity log.",
      });
      router.push(`/requests?id=${requestId}`);
    } catch (e) {
      toast({ tone: "error", title: "Couldn't run the demo", body: (e as Error).message });
    }
  };
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-600">One-click demo:</span>
        <Button size="sm" variant="secondary" onClick={() => run("approve")} data-testid="try-approval">
          ✓ Try: approval
        </Button>
        <Button size="sm" variant="danger" onClick={() => run("reject")} data-testid="try-rejection">
          ✕ Try: rejection
        </Button>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Submits a {state.config.leave.autoApproveMaxDays + 1}-day leave as {me.name}; {manager ? `${manager.name} (manager)` : "the manager"} then approves it, or rejects it with a comment.
      </p>
    </div>
  );
}
