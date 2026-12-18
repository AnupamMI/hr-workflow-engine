"use client";
// Admin settings: step time limits (SLA), the agents' escalation threshold, quorum and vote timeout, and off switches.
import { AgentSettings } from "./AgentSettings";
import { ControlSettings } from "./ControlSettings";
import { SlaSettings } from "./SlaSettings";
import { PageHeader } from "../ui";

export function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" subtitle="Time limits for each step, when agents must hand a case to a person, and the off switches." />
      <SlaSettings />
      <AgentSettings />
      <ControlSettings />
    </>
  );
}
