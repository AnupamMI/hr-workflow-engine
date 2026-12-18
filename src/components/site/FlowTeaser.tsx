"use client";
// The landing page's "how it works" in four steps: an event comes in, agents check it, they vote, and a person
// decides only when the vote (or a red-zone rule) says so. One step lights up at a time; reduced motion shows all.
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { cx } from "../ui";

const STEPS = [
  { icon: "inbox", title: "Event", text: "A leave request, a ticket, a candidate, a stuck step." },
  { icon: "spark", title: "Agents", text: "Rules and agents check it, each with only the tools it needs." },
  { icon: "check", title: "Vote", text: "Risk is weighed. Low risk is settled; every step leaves a reason." },
  { icon: "user", title: "Person, if needed", text: "High risk, disagreement or a red-zone topic goes to a person." },
];

export function FlowTeaser() {
  const reduce = useReducedMotion();
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setActive((a) => (a + 1) % (STEPS.length + 1)), 1400);
    return () => clearInterval(t);
  }, [reduce]);
  const lit = (i: number) => reduce || i <= active;

  return (
    <div className="relative" data-testid="flow-teaser">
      <ol className="relative grid gap-3 md:grid-cols-4">
        {/* The track the pulse runs along (desktop: horizontal). */}
        <span aria-hidden className="absolute left-[12.5%] right-[12.5%] top-7 hidden h-0.5 rounded-full bg-slate-200 md:block">
          <motion.span
            className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-emerald-500"
            animate={{ width: reduce ? "100%" : `${(Math.min(active, STEPS.length - 1) / (STEPS.length - 1)) * 100}%` }}
            transition={{ type: "spring", stiffness: 120, damping: 20 }}
          />
        </span>
        {STEPS.map((s, i) => (
          <li key={s.title} className="relative flex gap-3 md:flex-col md:items-center md:text-center">
            <motion.span
              animate={{ scale: !reduce && i === active ? 1.12 : 1 }}
              transition={{ type: "spring", stiffness: 400, damping: 18 }}
              className={cx(
                "relative z-10 grid h-14 w-14 shrink-0 place-items-center rounded-2xl ring-1 ring-inset transition-colors duration-500",
                lit(i) ? (i === STEPS.length - 1 ? "bg-emerald-500 text-white ring-emerald-600/30 shadow-lg shadow-emerald-500/30" : "bg-indigo-600 text-white ring-indigo-700/30 shadow-lg shadow-indigo-600/30") : "bg-white/80 text-slate-500 ring-slate-900/10",
              )}
            >
              <Icon name={s.icon} className="h-6 w-6" />
            </motion.span>
            <span>
              <span className="block text-sm font-semibold text-slate-900">
                <span className="mr-1 text-slate-400">{i + 1}.</span>
                {s.title}
              </span>
              <span className="mt-0.5 block text-sm text-slate-600">{s.text}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-5 flex flex-wrap items-center justify-center gap-2 text-center text-sm text-slate-600">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/10 px-2.5 py-1 font-medium text-indigo-700">
          <Icon name="check" className="h-4 w-4" /> Settled automatically, with “Why?”
        </span>
        <span className="text-slate-400">or</span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 font-medium text-emerald-700">
          <Icon name="user" className="h-4 w-4" /> A person decides, with the evidence
        </span>
      </p>
    </div>
  );
}
