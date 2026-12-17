import type { LeavePolicy } from "@/lib/engine/types";

export const leavePolicy: LeavePolicy = {
  annualEntitlement: { annual: 18, sick: 10, casual: 6 },
  noticeExempt: ["sick"],
  countWeekends: false,
  description: [
    "Annual leave: 18 working days a year.",
    "Sick leave: 10 days a year; no advance notice needed.",
    "Casual leave: 6 days a year.",
    "Weekends and public holidays are not counted as leave days.",
    "Resignations need a 30-day notice period.",
  ],
};

/** Notice period (calendar days) expected for resignations. */
export const RESIGNATION_NOTICE_DAYS = 30;

/** Leave can be applied for (or regularised) up to this many days back… */
export const LEAVE_MAX_PAST_DAYS = 30;
/** …and planned up to this many days ahead. */
export const LEAVE_MAX_FUTURE_DAYS = 365;
