import Link from "@/components/AppLink";
import type { ComponentProps, ReactNode } from "react";
import type { RequestStatus } from "@/lib/engine";
import { STATUS_LABELS } from "@/lib/format";

export function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

/** Small "?" that shows a short explanation on hover, focus or tap. */
export function Tip({ children, id, className, align = "center" }: { children: ReactNode; id?: string; className?: string; align?: "center" | "end" }) {
  return (
    <span className={cx("group relative inline-flex align-middle", className)}>
      <button
        type="button"
        aria-label="More info"
        aria-describedby={id}
        className="grid h-4 w-4 place-items-center rounded-full border border-slate-300 text-[10px] font-medium text-slate-500 transition-colors hover:border-slate-400 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-indigo-600"
      >
        ?
      </button>
      <span
        id={id}
        role="tooltip"
        className={cx(
          "pointer-events-none invisible absolute top-full z-50 mt-1.5 w-60 max-w-[calc(100vw-2rem)] rounded-lg",
          align === "end" ? "right-0" : "left-1/2 -translate-x-1/2",
          "glass-panel !rounded-lg px-2.5 py-1.5 text-xs font-normal leading-snug text-slate-800 opacity-0 transition-opacity duration-300 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100",
        )}
      >
        {children}
      </span>
    </span>
  );
}

export function PageHeader({ title, subtitle, actions, help }: { title: string; subtitle?: ReactNode; actions?: ReactNode; help?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-[-0.03em] text-slate-900 sm:text-[2.125rem]">
          {title}
          {help && <Tip>{help}</Tip>}
        </h1>
        {subtitle && <p className="mt-2 truncate text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("glass-card min-w-0 p-5 sm:p-6", className)}>
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-2">
          {title && <h2 className="text-sm font-medium text-slate-800">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

type Tone = "neutral" | "green" | "amber" | "red" | "blue" | "violet";

const TONES: Record<Tone, string> = {
  // Status colour only where it means something: green = settled, red = rejected/escalated. Everything else is neutral.
  neutral: "text-slate-600 ring-slate-900/10",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "text-slate-700 ring-slate-900/15",
  red: "bg-rose-50 text-rose-700 ring-rose-200",
  blue: "text-slate-600 ring-slate-900/10",
  violet: "text-slate-600 ring-slate-900/10",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", TONES[tone], className)}>
      {children}
    </span>
  );
}

const STATUS_TONE: Record<RequestStatus, Tone> = {
  submitted: "neutral",
  pending_approval: "amber",
  approved: "violet",
  completed: "green",
  rejected: "red",
};

export function StatusBadge({ status, humanTouched }: { status: RequestStatus; humanTouched?: boolean }) {
  return (
    <Badge tone={STATUS_TONE[status]}>
      {STATUS_LABELS[status]}
      {(status === "completed" || status === "approved") && humanTouched === false && <span className="font-normal opacity-80">automatically</span>}
    </Badge>
  );
}

/** Marks anything simulated or demo-only, so nobody mistakes it for a real integration. */
export function SimulatedTag({ children = "simulated" }: { children?: ReactNode }) {
  return <Badge tone="neutral" className="uppercase tracking-[0.12em] !text-[10px]">{children}</Badge>;
}

const BUTTON = {
  primary: "bg-accent hover:opacity-90 disabled:opacity-40",
  secondary: "text-slate-800 ring-1 ring-inset ring-slate-900/15 hover:bg-slate-900/5 disabled:text-slate-400",
  danger: "text-rose-700 ring-1 ring-inset ring-rose-300 hover:bg-rose-50",
  dangerSolid: "bg-rose-600 text-white hover:opacity-90",
  ghost: "text-slate-600 hover:bg-slate-900/5 hover:text-slate-900",
};

export type ButtonVariant = keyof typeof BUTTON;

export function buttonClass(variant: ButtonVariant = "primary", size: "sm" | "md" = "md"): string {
  return cx(
    "inline-flex items-center justify-center gap-1.5 rounded-full font-medium transition-[transform,background-color,opacity,color] duration-200 ease-out active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:active:scale-100",
    size === "sm" ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-sm",
    BUTTON[variant],
  );
}

export function Button({ variant = "primary", size = "md", className, ...props }: ComponentProps<"button"> & { variant?: ButtonVariant; size?: "sm" | "md" }) {
  return <button type="button" className={cx(buttonClass(variant, size), className)} {...props} />;
}

export function ButtonLink({ variant = "primary", size = "md", className, ...props }: ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: "sm" | "md" }) {
  return <Link className={cx(buttonClass(variant, size), className)} {...props} />;
}

/** Nothing to show: say why, and (when there is one) offer the one thing to do next. */
export function EmptyState({ children, action }: { children: ReactNode; action?: { href: string; label: string } }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-slate-900/10 px-4 py-8 text-center text-sm text-slate-500" data-testid="empty-state">
      <p>{children}</p>
      {action && (
        <ButtonLink href={action.href} size="sm" variant="secondary" className="mt-1">
          {action.label}
        </ButtonLink>
      )}
    </div>
  );
}

/** Label + control + hint + inline error. Give the control `{...fieldA11y(id, error)}` so screen readers hear the error. */
export function Field({ label, hint, children, htmlFor, error }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string; error?: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <label htmlFor={htmlFor} className="block text-sm font-medium text-slate-800">
          {label}
        </label>
        {hint && <Tip id={htmlFor ? `${htmlFor}-hint` : undefined}>{hint}</Tip>}
      </div>
      {children}
      {error && <FieldError id={htmlFor ? `${htmlFor}-error` : undefined}>{error}</FieldError>}
    </div>
  );
}

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-1 text-sm font-medium text-rose-700">
      {children}
    </p>
  );
}

/** aria-invalid + aria-describedby for a control inside <Field>. */
export function fieldA11y(id: string, error?: string, hasHint = false) {
  const describedBy = [hasHint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return { "aria-invalid": error ? true : undefined, "aria-describedby": describedBy || undefined };
}

/** Error-state ring for inputs. */
export const invalidClass = "ring-1 ring-rose-500 focus:ring-rose-500";

export const inputClass =
  "block w-full rounded-lg border-0 bg-slate-50 px-3 py-2 text-sm text-slate-900 ring-1 ring-inset ring-slate-900/10 placeholder:text-slate-400 transition-shadow duration-200 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-indigo-500";

/** Secondary information, collapsed by default so each screen leads with one thing. */
export function More({ children, label = "More", className }: { children: ReactNode; label?: string; className?: string }) {
  return (
    <details className={cx("group mt-8", className)} data-testid="more">
      <summary className="flex w-fit cursor-pointer select-none list-none items-center gap-2 rounded-full px-1 py-1 text-sm text-slate-500 transition-colors duration-200 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-500 [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="grid h-5 w-5 place-items-center rounded-full ring-1 ring-inset ring-slate-900/15 transition-transform duration-300 group-open:rotate-45">
          <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d="M6 2v8M2 6h8" />
          </svg>
        </span>
        <span className="group-open:hidden">{label}</span>
        <span className="hidden group-open:inline">Less</span>
      </summary>
      <div className="page-in mt-4">{children}</div>
    </details>
  );
}
