"use client";
// Admin settings: step time limits (SLA) and the agents' escalation threshold, quorum and vote timeout.
import { AgentSettings } from "./AgentSettings";
import { SlaSettings } from "./SlaSettings";
import { PageHeader } from "../ui";

export function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" subtitle="Time limits for each step, and when agents must hand a case to a person." />
      <SlaSettings />
      <AgentSettings />
    </>
  );
}
