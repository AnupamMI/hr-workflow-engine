"use client";
// Platform: the hash-chained event board — the live feed of agent messages and tool calls, and incident replay
// with the chain check.
import { useState } from "react";
import { Feed, Replay } from "../office/Office";
import { PageHeader } from "../ui";

export function EventsPage() {
  const [agentFilter, setAgentFilter] = useState("");
  const [incidentFilter, setIncidentFilter] = useState("");
  return (
    <>
      <PageHeader title="Event board" subtitle="Every agent message and tool call, threaded by incident; replay checks the hash chain." />
      <div className="space-y-4">
        <Feed agentFilter={agentFilter} setAgentFilter={setAgentFilter} incidentFilter={incidentFilter} setIncidentFilter={setIncidentFilter} />
        <Replay />
      </div>
    </>
  );
}
