import type { RuleConfig, WorkflowDefinition } from "@/lib/engine/types";
import workflowsJson from "./workflows.json";

export const workflows = workflowsJson as WorkflowDefinition[];

export const defaultConfig: RuleConfig = {
  leave: {
    autoApproveMaxDays: 3,
    teamClashLimit: 1,
    minNoticeDays: 7,
  },
  documents: {
    autoIssue: true,
  },
  ai: {
    confidenceThreshold: 0.6,
  },
  learning: {
    overrideThreshold: 3,
  },
  steps: {},
};
