// Policy as software: every rule change is a numbered version with a diff, checked against golden scenarios
// before it is published, and can be rolled back. Per-person exceptions live in a ledger and expire on their own.
import type { ISODate, ISODateTime, RuleConfig, RuleId } from "@/lib/engine/types";

/** The versioned part of the rule settings (workflow step switches are versioned with workflows, not here). */
export type PolicyRules = Omit<RuleConfig, "steps">;

export interface GoldenSummary {
  passed: number;
  total: number;
  failed: string[];
}

export interface PolicyVersion {
  id: string;
  n: number;
  rules: PolicyRules;
  at: ISODateTime;
  by: string;
  note: string;
  /** Golden scenario result at publish time (absent for engine-level changes that skip the editor). */
  golden?: GoldenSummary;
  /** Set when this version restores an earlier one. */
  rollbackOf?: string;
  /** Company overrides of the group rules at this version. */
  overrides?: PolicyOverrides;
  /** Policy clauses in force at this version (from the gap detector). */
  clauses?: string[];
  /** Workflows described in plain language and published (Extra B2). */
  processes?: import("@/lib/process/parse").ProcessSpec[];
}

/** companyId → setting path → value. Anything not listed is inherited from the group (AceVector) rules. */
export type PolicyOverrides = Record<string, Record<string, number | boolean>>;

export interface PolicyException {
  id: string;
  employeeId: string;
  ruleId: RuleId;
  /** HR's reason. Shown in the ledger to HR/Admin; never written to the audit log. */
  reason: string;
  from: ISODate;
  until: ISODate;
  approvedBy: { id: string; name: string };
  at: ISODateTime;
  revokedAt?: ISODateTime;
  revokedBy?: string;
}

export interface PolicyBook {
  active: string;
  versions: PolicyVersion[];
  exceptions: PolicyException[];
  /** Active company overrides (multi-company inheritance). */
  overrides?: PolicyOverrides;
  /** Unanswered questions and approved clauses (policy gap detector). */
  gaps?: import("./gaps").GapsState;
  /** Published described processes in force. */
  processes?: import("@/lib/process/parse").ProcessSpec[];
}
