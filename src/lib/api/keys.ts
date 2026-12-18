/** Demo key for the inbound webhook (override with HR_DEMO_WEBHOOK_KEY). Not a secret: shown on the API page. */
export const DEMO_WEBHOOK_KEY = "demo-webhook-key";

/**
 * Read-only key for the Google Sheets CSV feed (override with PRAVAH_READ_KEY). Not a secret: it sits in the
 * IMPORTDATA formula. It only ever reads synthetic seed data, masked. Production would use the Google Sheets API
 * with a service account (OAuth) instead of a key in the URL.
 */
export const DEMO_READ_KEY = "demo-read-key";

/**
 * Demo API keys for the MCP server, one per role, so permission checks can be tried.
 * Each key acts as one synthetic person with that role's scope. Production would use OAuth per user.
 */
export const MCP_DEMO_KEYS = {
  "demo-mcp-hr": { role: "hr", id: "e27", label: "MCP demo key (HR)" },
  "demo-mcp-manager": { role: "manager", id: "e02", label: "MCP demo key (Manager)" },
  "demo-mcp-employee": { role: "employee", id: "e04", label: "MCP demo key (Employee)" },
} as const;
