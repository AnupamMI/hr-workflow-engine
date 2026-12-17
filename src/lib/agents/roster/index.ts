// The AgentOS roster: 12 brief agents + Ops liaison + Auditor, plus 4 hiring pipeline agents.
import type { Agent } from "../types";
import { chiefAgent, makeAuditor, opsAgent, workflowAgent } from "./core";
import { HIRING_AGENTS } from "./hiring";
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

/** The 14 brief + system agents, then the Phase 2b hiring pipeline agents. */
export const CORE_AGENT_COUNT = base.length + 1;
export const ROSTER: Agent[] = [...base, ...HIRING_AGENTS, makeAuditor(() => ROSTER)];

export function agentById(id: string): Agent | undefined {
  return ROSTER.find((a) => a.id === id);
}

export * from "./core";
export * from "./hiring";
export * from "./people";
export * from "./talent";
