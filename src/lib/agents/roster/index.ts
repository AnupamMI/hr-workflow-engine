// The AgentOS roster: 12 brief agents + Ops liaison + Auditor.
import type { Agent } from "../types";
import { chiefAgent, makeAuditor, opsAgent, workflowAgent } from "./core";
import { analystAgent, helpdeskAgent, meetingsAgent, policyAgent, pulseAgent } from "./people";
import { learningAgent, onboardingAgent, orgAgent, performanceAgent, recruiterAgent } from "./talent";

const base: Agent[] = [
  chiefAgent,
  workflowAgent,
  policyAgent,
  recruiterAgent,
  onboardingAgent,
  learningAgent,
  pulseAgent,
  orgAgent,
  performanceAgent,
  helpdeskAgent,
  meetingsAgent,
  analystAgent,
  opsAgent,
];

export const ROSTER: Agent[] = [...base, makeAuditor(() => ROSTER)];

export function agentById(id: string): Agent | undefined {
  return ROSTER.find((a) => a.id === id);
}

export * from "./core";
export * from "./people";
export * from "./talent";
