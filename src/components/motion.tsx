"use client";
// Shared motion pieces: hover/tap/focus popovers, fade-in lists and lifting cards. All of them respect
// prefers-reduced-motion through <MotionConfig reducedMotion="user"> in the layout.
import { AnimatePresence, MotionConfig, motion, type HTMLMotionProps } from "motion/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cx } from "./ui";

export const spring = { type: "spring" as const, stiffness: 420, damping: 30, mass: 0.7 };

export function MotionRoot({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

/**
 * A trigger that pops open a small glass panel on hover (after 150 ms), keyboard focus or tap.
 * The panel is absolutely positioned, so nothing around it moves.
 */
export function HoverPop({
  children,
  content,
  className,
  panelClassName,
  align = "center",
  tapToggle = true,
  focusable = true,
  label,
}: {
  children: ReactNode;
  content: ReactNode;
  className?: string;
  panelClassName?: string;
  align?: "center" | "start" | "end";
  /** Tap opens it on touch screens. Turn off when the trigger is a link. */
  tapToggle?: boolean;
  /** Make the wrapper itself focusable (off when it already contains a button or link). */
  focusable?: boolean;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const lastPointer = useRef<string>("mouse");
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const later = (v: boolean, ms: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(v), ms);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div
      ref={ref}
      className={cx("relative", className)}
      tabIndex={focusable ? 0 : undefined}
      aria-describedby={open ? id : undefined}
      aria-label={label}
      onPointerDown={(e) => (lastPointer.current = e.pointerType)}
      onPointerEnter={(e) => e.pointerType === "mouse" && later(true, 150)}
      onPointerLeave={(e) => e.pointerType === "mouse" && later(false, 100)}
      onFocus={(e) => e.currentTarget.matches(":focus-visible, :has(:focus-visible)") && later(true, 0)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && later(false, 0)}
      onClick={() => tapToggle && lastPointer.current !== "mouse" && setOpen((o) => !o)}
    >
      {children}
      <AnimatePresence>
        {open && (
          <motion.div
            id={id}
            role="tooltip"
            initial={{ opacity: 0, scale: 0.94, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -2, transition: { duration: 0.1 } }}
            transition={spring}
            style={{ transformOrigin: align === "start" ? "top left" : align === "end" ? "top right" : "top center" }}
            className={cx(
              "glass-panel pointer-events-none absolute top-full z-40 mt-2 w-64 max-w-[80vw] p-3 text-left text-sm font-normal text-slate-700",
              align === "center" && "left-1/2 -translate-x-1/2",
              align === "start" && "left-0",
              align === "end" && "right-0",
              panelClassName,
            )}
          >
            {content}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Items that fade and slide in, one after another. */
export function FadeIn({ i = 0, className, children, ...rest }: { i?: number; className?: string; children: ReactNode } & Omit<HTMLMotionProps<"div">, "children">) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: Math.min(i, 12) * 0.035 }} className={className} {...rest}>
      {children}
    </motion.div>
  );
}

export const FadeLi = ({ i = 0, className, children }: { i?: number; className?: string; children: ReactNode }) => (
  <motion.li layout="position" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ ...spring, delay: Math.min(i, 12) * 0.035 }} className={className}>
    {children}
  </motion.li>
);

/** "Label: value" row for popovers. */
export function PopRow({ k, children }: { k: string; children: ReactNode }) {
  return (
    <p className="flex justify-between gap-3 py-0.5">
      <span className="text-slate-500">{k}</span>
      <span className="text-right font-medium text-slate-900">{children}</span>
    </p>
  );
}
