"use client";
// HR: the cases agents escalated to a person, each with its votes, reasons and evidence.
import { useCurrent } from "@/lib/store/hooks";
import { CallWidget } from "../office/CallWidget";
import { ReviewQueue, reviewQueueOf } from "../office/Office";
import { VoteBars } from "../office/VoteBars";
import { Card, EmptyState, PageHeader } from "../ui";

export function ReviewsPage() {
  const { state } = useCurrent();
  const queue = reviewQueueOf(state);
  const ballots = state.agentos.ballots.slice(-6).reverse();
  return (
    <>
      <PageHeader
        title="Reviews"
        subtitle={`${queue.length} waiting for a person`}
        help="Agents escalate when the weighted risk reaches the threshold, when they disagree, when too few voted, or for any red-zone topic. You decide; they recommend."
      />
      <CallWidget />
      <div className="space-y-4">
        <ReviewQueue queue={queue} role="hr" />
        <Card title={`Recent votes (threshold ${state.agentos.settings.escalateThreshold.toFixed(2)})`}>
          {ballots.length ? (
            <div className="space-y-5" data-testid="votes">
              {ballots.map((b) => (
                <VoteBars key={b.id} ballot={b} />
              ))}
            </div>
          ) : (
            <EmptyState action={{ href: "/hiring", label: "Open hiring" }}>No votes yet. They appear when two or more agents weigh in on a risky case.</EmptyState>
          )}
        </Card>
      </div>
    </>
  );
}
