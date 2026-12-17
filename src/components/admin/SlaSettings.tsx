"use client";
// Admin: how long each person-step has before it is overdue (reminders start) and, after a further full SLA,
// escalates. Changes apply to steps that start from now on, and are written to the activity log.
import { useState, type FormEvent } from "react";
import { activeVersion, publishPolicy, rulesOf, setPath } from "@/lib/policy";
import { useCurrent } from "@/lib/store/hooks";
import { dispatch } from "@/lib/store/store";
import { z } from "zod";
import { validate, type FieldErrors } from "@/lib/validation";
import { toast } from "../Toaster";
import { Button, Card, Field, Tip, cx, fieldA11y, inputClass, invalidClass } from "../ui";

const slaSchema = z.object({
  normalHours: z.coerce.number({ message: "Enter a number of hours." }).int("Whole hours only.").min(1, "At least 1 hour.").max(168, "At most 168 hours (7 days)."),
  urgentHours: z.coerce.number({ message: "Enter a number of hours." }).int("Whole hours only.").min(1, "At least 1 hour.").max(72, "At most 72 hours."),
});

export function SlaSettings() {
  const { state, ctx } = useCurrent();
  const [normal, setNormal] = useState(String(state.config.sla.normalHours));
  const [urgent, setUrgent] = useState(String(state.config.sla.urgentHours));
  const [errors, setErrors] = useState<FieldErrors>({});

  const save = (e: FormEvent) => {
    e.preventDefault();
    const v = validate(slaSchema, { normalHours: normal, urgentHours: urgent });
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    if (v.data.normalHours === state.config.sla.normalHours && v.data.urgentHours === state.config.sla.urgentHours) {
      toast({ tone: "info", title: "Nothing changed" });
      return;
    }
    try {
      // Goes through the golden scenarios like any policy change, and becomes a new policy version.
      const next = dispatch((s) => publishPolicy(s, setPath(setPath(rulesOf(s.config), "sla.normalHours", v.data.normalHours), "sla.urgentHours", v.data.urgentHours), "SLA settings", ctx()));
      toast({ tone: "success", title: `SLA updated (policy ${activeVersion(next).id})`, body: `Normal ${v.data.normalHours} h, urgent ${v.data.urgentHours} h. Applies to steps that start from now on.` });
    } catch (err) {
      toast({ tone: "error", title: "Could not save", body: (err as Error).message });
    }
  };

  return (
    <Card title={<span className="flex items-center gap-1.5">Step SLA (due dates) <Tip>A step is due this many hours after it starts. Once overdue, the owner gets a reminder each time the clock moves; after a further full SLA it escalates.</Tip></span>} className="mt-4">
      <form onSubmit={save} noValidate className="grid items-start gap-4 sm:grid-cols-[1fr_1fr_auto]">
        <Field label="Normal steps (hours)" htmlFor="sla-normal" error={errors.normalHours}>
          <input id="sla-normal" type="number" inputMode="numeric" min={1} max={168} className={cx(inputClass, errors.normalHours && invalidClass)} {...fieldA11y("sla-normal", errors.normalHours)} value={normal} onChange={(e) => setNormal(e.target.value)} />
        </Field>
        <Field label="Urgent steps (hours)" htmlFor="sla-urgent" error={errors.urgentHours}>
          <input id="sla-urgent" type="number" inputMode="numeric" min={1} max={72} className={cx(inputClass, errors.urgentHours && invalidClass)} {...fieldA11y("sla-urgent", errors.urgentHours)} value={urgent} onChange={(e) => setUrgent(e.target.value)} />
        </Field>
        <Button type="submit" className="sm:mt-7">Save</Button>
      </form>
    </Card>
  );
}
