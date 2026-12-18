// Which requests a role may list on /requests, and the status/type filter.
import type { AppState, HRRequest, RequestStatus, RequestType } from "@/lib/engine";

export type ListRole = "employee" | "manager" | "hr" | "admin" | "platform";

/** Employee: own requests. Manager: own + direct reports'. HR, Admin and Platform: everyone's. Newest first. */
export function requestsVisibleTo(state: AppState, role: ListRole, actorId: string): HRRequest[] {
  let list = state.requests;
  if (role === "employee") list = list.filter((r) => r.employeeId === actorId);
  else if (role === "manager") {
    const team = new Set(state.employees.filter((e) => e.managerId === actorId).map((e) => e.id));
    list = list.filter((r) => r.employeeId === actorId || team.has(r.employeeId));
  }
  return list.slice().reverse();
}

export function filterRequests(list: HRRequest[], status: RequestStatus | "all", type: RequestType | "all"): HRRequest[] {
  return list.filter((r) => (status === "all" || r.status === status) && (type === "all" || r.type === type));
}
