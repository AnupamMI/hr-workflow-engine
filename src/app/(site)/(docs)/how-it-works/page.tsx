import type { Metadata } from "next";
import { AgentOSHowItWorks } from "@/components/AgentOSDocs";
import { INCIDENT_MERMAID, OVERVIEW_MERMAID } from "@/data/agentosDocs";
import { MermaidDiagram } from "@/components/MermaidDiagram";
import { PortalDocs } from "@/components/PortalDocs";
import { Card, PageHeader } from "@/components/ui";
import { REMINDER_RULES, SIMULATED, STATE_TABLE, WORKFLOW_MERMAID } from "@/data/howItWorks";

export const metadata: Metadata = { title: "How it works" };

export default function Page() {
  return (
    <>
      <PageHeader title="How it works" subtitle="Who owns each step, what each status means, and who sees what in each portal." />
      <div className="space-y-4">
        <Card title="Architecture">
          <MermaidDiagram source={OVERVIEW_MERMAID} label="Architecture: the REST API calls the workflow engine; the engine checks policy as software and publishes events to the hash-chained event board; 18 agents in four groups (Core, People, Talent, System) read the board and act on the engine only through permitted tools; the Agent Office shows their work; connectors to the HR system, payroll, IT, learning, email and calls are SIMULATED." />
        </Card>

        <Card title="Incident flow">
          <MermaidDiagram source={INCIDENT_MERMAID} label="Incident flow: an event reaches the board, the Chief routes it, agents decide from their rule tables. A red zone goes straight to a review card and a call, then a person decides, with no vote. Otherwise, if two or more agents are involved or a risk tag appears, they vote: below the threshold the agents settle; at or above it, a split of 0.6 or more, or fewer than 2 votes sends a review card and a SIMULATED call to a person. Actions then run through permitted tools and are written to the audit log and hash-chained board." />
        </Card>

        <Card title="Request lifecycle (example: leave)">
          <MermaidDiagram source={WORKFLOW_MERMAID} label="Leave workflow: Submitted, rules check, Pending Approval with the manager, Approved or Rejected, HR records it, Completed." />
        </Card>

        <Card title="Steps">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
            <li><b>Submitted</b> by the employee — owner: employee.</li>
            <li><b>Auto check</b> — owner: system, immediately. Balance, notice, length, team clash, overlap, holidays.</li>
            <li><b>Manager approval</b> (Pending Approval) — owner: the employee&apos;s manager, due within the SLA. Skipped when the rules approve on their own.</li>
            <li><b>HR records it</b> — owner: the company&apos;s HR partner, due within the SLA. Updates the balance and notifies the employee and manager → Completed.</li>
          </ol>
          <p className="mt-2 text-sm text-slate-600">Every request shows its current step as &ldquo;Next task: &lt;owner&gt;, due &lt;date&gt;&rdquo;.</p>
        </Card>

        <Card title="Statuses">
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2 font-medium sm:pl-0">Status</th>
                  <th className="px-2 py-2 font-medium">Meaning</th>
                  <th className="px-2 py-2 font-medium">Who acts</th>
                  <th className="px-4 py-2 font-medium sm:pr-0">Can move to</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 align-top">
                {STATE_TABLE.map((r) => (
                  <tr key={r.status}>
                    <td className="whitespace-nowrap px-4 py-2 font-medium text-slate-900 sm:pl-0">{r.status}</td>
                    <td className="px-2 py-2 text-slate-700">{r.meaning}</td>
                    <td className="px-2 py-2 text-slate-700">{r.owner}</td>
                    <td className="px-4 py-2 text-slate-700 sm:pr-0">{r.next}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Reminders and escalation">
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
              {REMINDER_RULES.map((t) => <li key={t}>{t}</li>)}
            </ul>
          </Card>
          <Card title="What is simulated">
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
              {SIMULATED.map((t) => <li key={t}>{t}</li>)}
            </ul>
          </Card>
        </div>

        <Card title="Try it">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
            <li>On the landing page, enter the <b>Employee</b> portal (Kavya), open the profile menu (top right) and choose <b>Try approval</b>: Priya (manager) approves; the next task is HR recording it.</li>
            <li>Switch portal to <b>HR</b> (Deepak) → Today → <b>Finish</b>. Status becomes Completed.</li>
            <li>Back in the Employee portal, choose <b>Try rejection</b>: Priya rejects with a comment; see it in the activity log.</li>
            <li>Or by hand: apply for 5+ days of leave, switch portal to <b>Manager</b> → Approvals → Approve / Reject (a comment is required to reject).</li>
            <li>Choose <b>Simulate time passing</b> in the profile menu on a pending request to see overdue reminders arrive in the bell.</li>
          </ol>
        </Card>

        <PortalDocs />

        <AgentOSHowItWorks />
      </div>
    </>
  );
}
