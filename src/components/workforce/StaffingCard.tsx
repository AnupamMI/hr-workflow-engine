"use client";
// HR / Admin: sale staffing. Forecast (SIMULATED) vs staffed → gap → offer shifts to people the rules allow → sale-mode
// leave rules → temps for whatever is still short.
import { Fragment, useState } from "react";
import { OPS_FEED_LABEL } from "@/data/agentos/ops";
import { CONTRACT_WEEKLY_HOURS, MIN_REST_HOURS, STAFF_POOL, WEEKLY_HOURS_CAP } from "@/data/workforce";
import { useCurrent } from "@/lib/store/hooks";
import { isAutomationOn } from "@/lib/controls/switches";
import { dispatch } from "@/lib/store/store";
import { makeOffer, offerChecks, requestTemps, setSaleMode, staffingGaps } from "@/lib/workforce";
import { toast } from "../Toaster";
import { Badge, Button, Card, SimulatedTag, Tip, cx } from "../ui";

export function StaffingCard() {
  const { state, ctx } = useCurrent();
  const rows = staffingGaps(state);
  const offersOn = isAutomationOn(state, "shift_offers");
  const [open, setOpen] = useState<string | null>(() => {
    const g = rows.find((r) => r.gap > 0);
    return g ? `${g.warehouse}|${g.date}|${g.shift}` : null;
  });
  const sm = state.workforce.saleMode;
  const name = (id: string) => state.employees.find((e) => e.id === id)?.name ?? id;
  const run = (fn: () => void, ok: string) => {
    try {
      fn();
      toast({ tone: "success", title: ok });
    } catch (err) {
      toast({ tone: "error", title: "Not done", body: (err as Error).message });
    }
  };
  return (
    <Card
      title={
        <span className="flex items-center gap-1.5">
          Sale staffing
          <Tip>
            Needed = forecast orders ÷ orders one picker handles, rounded up. Offers must pass every rule: picking skill, at least {MIN_REST_HOURS} h rest since the last shift, at most {WEEKLY_HOURS_CAP} h in the week (Factories Act s.51), not on leave. Hours above {CONTRACT_WEEKLY_HOURS} a week are overtime.
          </Tip>
        </span>
      }
      className="mt-4"
      action={
        <Button size="sm" variant={sm ? "secondary" : "primary"} onClick={() => run(() => dispatch((s) => setSaleMode(s, !sm, ctx())), sm ? "Sale mode off" : "Sale mode on")} data-testid="sale-mode">
          {sm ? "Turn sale mode off" : "Turn sale mode on"}
        </Button>
      }
    >
      <p className="mb-3 text-xs text-slate-600">
        {OPS_FEED_LABEL} <SimulatedTag />{" "}
        {sm ? (
          <strong className="text-amber-800" data-testid="sale-mode-on">
            Sale mode is on ({sm.from} → {sm.to}, {sm.warehouses.join(", ")}): warehouse leave in the window needs a person; emergencies are still approved provisionally.
          </strong>
        ) : (
          "Sale mode is off: normal leave rules."
        )}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-left text-sm" data-testid="staffing">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="py-1 pr-2 font-medium">Warehouse · shift</th>
              <th className="py-1 pr-2 text-right font-medium">Needed</th>
              <th className="py-1 pr-2 text-right font-medium">Staffed</th>
              <th className="py-1 pr-2 text-right font-medium">Offers taken</th>
              <th className="py-1 pr-2 text-right font-medium">Gap</th>
              <th className="py-1 font-medium" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => {
              const key = `${r.warehouse}|${r.date}|${r.shift}`;
              const temps = state.workforce.temps.filter((t) => t.warehouse === r.warehouse && t.date === r.date && t.shiftId === r.shift).reduce((a, t) => a + t.count, 0);
              return (
                <Fragment key={key}>
                  <tr>
                    <td className="py-1.5 pr-2">
                      {r.warehouse} · {r.shift} <span className="text-xs text-slate-500">{r.date}</span>
                    </td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{r.needed}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{r.staffed}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{r.accepted}</td>
                    <td className="py-1.5 pr-2 text-right">
                      <Badge tone={r.gap ? "red" : "green"}>{r.gap ? `${r.gap} short${temps ? ` · ${temps} temps asked` : ""}` : "covered"}</Badge>
                    </td>
                    <td className="py-1.5 text-right">
                      {r.gap > 0 && (
                        <button type="button" className="text-xs text-indigo-700 underline" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key} data-testid={`fill-${r.warehouse}-${r.shift}`}>
                          {open === key ? "Close" : "Fill"}
                        </button>
                      )}
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows
        .filter((r) => open === `${r.warehouse}|${r.date}|${r.shift}` && r.gap > 0)
        .map((r) => {
          const temps = state.workforce.temps.filter((t) => t.warehouse === r.warehouse && t.date === r.date && t.shiftId === r.shift).reduce((a, t) => a + t.count, 0);
          const left = r.gap - temps;
          return (
            <section key="panel" className="mt-3 rounded-xl bg-slate-50/80 p-3 ring-1 ring-slate-900/5" aria-label={`Fill ${r.warehouse} ${r.shift}`}>
              <h3 className="mb-2 text-sm font-semibold text-slate-900">
                Who can take {r.warehouse} · {r.shift} on {r.date}
              </h3>
              {!offersOn && (
                <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200" data-testid="offers-off">
                  Shift offers are switched off (Admin → Settings). This gap is a card in the HR review queue: arrange cover by hand.
                </p>
              )}
              <ul className="space-y-1.5" data-testid="candidates">
                          {STAFF_POOL.map((p) => {
                            const c = offerChecks(state, p.employeeId, r.date, r.shift, r.warehouse);
                            const existing = state.workforce.offers.find((o) => o.employeeId === p.employeeId && o.date === r.date && o.shiftId === r.shift && o.status !== "declined");
                            return (
                              <li key={p.employeeId} className="flex flex-wrap items-center gap-1.5 text-xs">
                                <span className="w-32 font-medium text-slate-800">{name(p.employeeId)}</span>
                                {c.checks.map((x) => (
                                  <span key={x.rule} title={x.detail} className={cx("rounded px-1.5 py-0.5 ring-1", x.ok ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-rose-50 text-rose-800 ring-rose-200")}>
                                    {x.ok ? "✓" : "✗"} {x.ok ? x.rule : x.detail}
                                  </span>
                                ))}
                                {existing ? (
                                  <Badge tone={existing.status === "accepted" ? "green" : "amber"}>{existing.status}</Badge>
                                ) : (
                                  c.eligible && offersOn && (
                                    <Button size="sm" className="ml-auto" onClick={() => run(() => dispatch((s) => makeOffer(s, { employeeId: p.employeeId, warehouse: r.warehouse, date: r.date, shiftId: r.shift }, ctx())), `Shift offered to ${name(p.employeeId)}`)} data-testid={`offer-${p.employeeId}`}>
                                      Offer{c.otHours ? ` (${c.otHours} h overtime)` : ""}
                                    </Button>
                                  )
                                )}
                              </li>
                            );
                          })}
                        </ul>
                        {left > 0 && (
                          <Button size="sm" variant="secondary" className="mt-2" onClick={() => run(() => dispatch((s) => requestTemps(s, { warehouse: r.warehouse, date: r.date, shiftId: r.shift }, ctx())), "Temps requested; onboarding tasks created")} data-testid="request-temps">
                            Ask the agency for {left} temp{left > 1 ? "s" : ""} <SimulatedTag />
                          </Button>
                        )}
            </section>
          );
        })}
    </Card>
  );
}
