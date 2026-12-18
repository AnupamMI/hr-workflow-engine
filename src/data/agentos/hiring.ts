// SYNTHETIC interviewer calendars and scripted interview answers for the hiring pipeline demo.
// Made-up text; the answers are written so the rubric has something to find (or not).

export interface InterviewerCalendar {
  employeeId: string;
  /** Busy hours as "YYYY-MM-DD HH" in IST (each blocks one hour). */
  busy: string[];
}

/** Interviews are 1 hour, weekdays, starting 10:00–16:00 IST. */
export const INTERVIEW_HOURS = [10, 11, 12, 14, 15, 16];

export const INTERVIEWERS: Record<string, InterviewerCalendar[]> = {
  "JOB-1": [
    { employeeId: "e13", busy: ["2026-12-18 10", "2026-12-18 11", "2026-12-18 14", "2026-12-21 10"] },
    { employeeId: "e14", busy: ["2026-12-18 12", "2026-12-18 15", "2026-12-21 11"] },
  ],
};

/**
 * Scripted answers keyed by candidate, then by skill (or "general"). `followUp` is used when the first answer
 * scores 2 or less and the interviewer asks for a concrete example.
 */
export const SCRIPTED_ANSWERS: Record<string, Record<string, { answer: string; followUp?: string }>> = {
  "CAND-01": {
    "general-2": { answer: "I chose a feature flag rollout because the partner had no sandbox. We shipped in 3 days with zero incidents." },
    java: { answer: "I built the order-sync service in Java 17 at my last company. I reduced p95 latency from 900 ms to 220 ms by batching writes, because single-row inserts were the bottleneck." },
    postgres: { answer: "I tuned Postgres for a 2 TB orders table. I added partial indexes and partitioning, which cut a nightly report from 40 minutes to 6 minutes." },
    kubernetes: { answer: "I set up Kubernetes deployments with HPA for our integration workers. We chose queue-length autoscaling instead of CPU because the work was I/O bound." },
    kafka: { answer: "I used Kafka for order events.", followUp: "I fixed a consumer lag problem by increasing partitions from 6 to 24, so that each warehouse had its own ordering key." },
    general: { answer: "First I would read the partner API docs, then I would write contract tests. Finally I would ship behind a flag so that we can roll back." },
  },
  "CAND-02": {
    "general-2": { answer: "I would wait for more information." },
    java: { answer: "I wrote Java services for payments. I improved test coverage from 40% to 75%." },
    postgres: { answer: "I know Postgres well.", followUp: "I mostly wrote queries; the DBA team handled tuning." },
    testing: { answer: "I added contract tests between services because integration bugs were reaching production. Flaky tests dropped by 30%." },
    general: { answer: "I would ask the team for context and then start small." },
  },
  "CAND-04": {
    "general-2": { answer: "I picked the simpler queue design because the team had 2 weeks. It handled 3x the expected load." },
    java: { answer: "Java is my main language.", followUp: "I mostly maintain existing code." },
    kubernetes: { answer: "Kubernetes.", followUp: "I have read about it." },
    kafka: { answer: "I designed a Kafka pipeline for 50,000 orders a minute. I chose idempotent producers because duplicates broke billing." },
    testing: { answer: "I built a load test suite. It found a memory leak that cut throughput by 40%." },
    "system design": { answer: "I led the redesign of our inventory service, instead of patching it, so that stock updates became event-driven." },
    general: { answer: "First I would map the data flow, then pick the riskiest piece to prototype." },
  },
};

/** Generic fallback so any candidate can be interviewed in the demo. */
export const DEFAULT_ANSWER = { answer: "I have some experience with this.", followUp: "I would need to look it up." };

/**
 * SYNTHETIC onboarding documents: what the joiner declared vs what the (SIMULATED) document reader extracted.
 * ID numbers are stored as last 4 digits only.
 */
export const JOINER_DOCUMENTS: Record<string, { declared: Record<string, string>; extracted: Record<string, string> }> = {
  "Zoya Khan": {
    declared: { name: "Zoya Khan", dateOfBirth: "1997-04-12", degree: "B.Tech Computer Science", idLast4: "4821" },
    extracted: { name: "Zoya Khan", dateOfBirth: "1997-04-12", degree: "B.Tech Computer Science", idLast4: "4821" },
  },
  "Arnav Sethi": {
    declared: { name: "Arnav Sethi", dateOfBirth: "1995-09-30", degree: "MBA", idLast4: "1190" },
    extracted: { name: "Arnav Seth", dateOfBirth: "1995-09-03", degree: "MBA", idLast4: "1190" },
  },
};
