import type { Employee, LeaveBalances } from "@/lib/engine/types";

type Row = [
  id: string,
  name: string,
  title: string,
  jobFamily: Employee["jobFamily"],
  departmentId: string,
  managerId: string | null,
  bandId: string,
  salary: number,
  joinDate: string,
  location: string,
  isHR?: boolean,
];

const companyOf: Record<string, string> = {
  "sd-eng": "snapdeal",
  "sd-cat": "snapdeal",
  "uc-prod": "unicommerce",
  "uc-cs": "unicommerce",
  "st-fin": "stellaro",
  "st-hr": "stellaro",
};

const domainOf: Record<string, string> = {
  snapdeal: "snapdeal.example",
  unicommerce: "unicommerce.example",
  stellaro: "stellaro.example",
};

// Hierarchy: each company has one leader (managerId null); department heads report to the leader;
// everyone else reports within their department.
const rows: Row[] = [
  // Snapdeal — Engineering
  ["e01", "Rohan Mehta", "VP Engineering", "engineering", "sd-eng", null, "B5", 5_200_000, "2016-04-11", "New Delhi"],
  ["e02", "Priya Sharma", "Engineering Manager", "engineering", "sd-eng", "e01", "B4", 3_200_000, "2018-07-02", "New Delhi"],
  ["e03", "Arjun Nair", "Senior Software Engineer", "engineering", "sd-eng", "e02", "B3", 2_100_000, "2020-01-13", "New Delhi"],
  ["e04", "Kavya Iyer", "Software Engineer", "engineering", "sd-eng", "e02", "B2", 1_250_000, "2022-08-01", "New Delhi"],
  ["e05", "Vikram Singh", "Software Engineer", "engineering", "sd-eng", "e02", "B2", 1_100_000, "2023-03-06", "Remote"],
  // Snapdeal — Category & Sales
  ["e06", "Neha Gupta", "Head of Category", "sales", "sd-cat", "e01", "B4", 3_000_000, "2017-09-18", "New Delhi"],
  ["e07", "Aditya Rao", "Category Manager", "sales", "sd-cat", "e06", "B3", 1_800_000, "2019-11-04", "New Delhi"],
  ["e08", "Sneha Kulkarni", "Category Associate", "sales", "sd-cat", "e07", "B1", 650_000, "2024-06-17", "New Delhi"],
  ["e09", "Rahul Verma", "Sales Executive", "sales", "sd-cat", "e06", "B1", 600_000, "2024-01-08", "Mumbai"],
  ["e10", "Pooja Desai", "Senior Sales Executive", "sales", "sd-cat", "e06", "B2", 950_000, "2021-05-24", "Mumbai"],
  // Unicommerce — Product & Engineering
  ["e11", "Karan Malhotra", "CTO", "engineering", "uc-prod", null, "B5", 6_000_000, "2015-02-02", "Gurugram"],
  ["e12", "Ananya Krishnan", "Product Manager", "product", "uc-prod", "e11", "B4", 2_800_000, "2019-08-19", "Gurugram"],
  ["e13", "Siddharth Joshi", "Senior Engineer", "engineering", "uc-prod", "e11", "B3", 2_300_000, "2018-12-03", "Gurugram"],
  ["e14", "Meera Pillai", "Software Engineer", "engineering", "uc-prod", "e13", "B2", 1_300_000, "2022-02-14", "Gurugram"],
  ["e15", "Ishaan Chopra", "QA Engineer", "engineering", "uc-prod", "e13", "B2", 1_000_000, "2023-07-10", "Remote"],
  // Unicommerce — Customer Success
  ["e16", "Divya Menon", "Head of Customer Success", "support", "uc-cs", "e11", "B4", 2_700_000, "2018-03-26", "Gurugram"],
  ["e17", "Farhan Ali", "Customer Success Manager", "support", "uc-cs", "e16", "B3", 1_600_000, "2020-10-05", "Gurugram"],
  ["e18", "Ritu Saxena", "Support Specialist", "support", "uc-cs", "e17", "B1", 550_000, "2024-09-02", "Gurugram"],
  ["e19", "Manish Yadav", "Support Specialist", "support", "uc-cs", "e17", "B1", 520_000, "2025-01-20", "Jaipur"],
  ["e20", "Tanvi Bhatt", "Onboarding Specialist", "operations", "uc-cs", "e16", "B2", 900_000, "2021-12-13", "Gurugram"],
  // Stellaro — Finance
  ["e21", "Suresh Reddy", "CFO", "finance", "st-fin", null, "B5", 5_500_000, "2016-06-06", "Bengaluru"],
  ["e22", "Lakshmi Narayan", "Finance Manager", "finance", "st-fin", "e21", "B4", 2_900_000, "2018-10-15", "Bengaluru"],
  ["e23", "Amit Kumar", "Accountant", "finance", "st-fin", "e22", "B2", 850_000, "2022-04-04", "Bengaluru"],
  ["e24", "Nisha Agarwal", "Payroll Analyst", "finance", "st-fin", "e22", "B2", 1_050_000, "2021-07-19", "Bengaluru"],
  ["e25", "Gaurav Bansal", "Financial Analyst", "finance", "st-fin", "e22", "B3", 1_700_000, "2020-02-24", "Bengaluru"],
  // Stellaro — People & HR (group shared service)
  ["e26", "Shalini Kapoor", "Head of People", "hr", "st-hr", "e21", "B4", 3_100_000, "2017-01-09", "Bengaluru", true],
  ["e27", "Deepak Sinha", "HR Business Partner", "hr", "st-hr", "e26", "B3", 1_900_000, "2019-05-13", "Bengaluru", true],
  ["e28", "Aisha Khan", "Talent Acquisition Specialist", "hr", "st-hr", "e26", "B2", 1_000_000, "2022-11-21", "Bengaluru"],
  ["e29", "Varun Thakur", "HR Operations Executive", "hr", "st-hr", "e27", "B2", 880_000, "2023-02-27", "Bengaluru", true],
  ["e30", "Riya Sen", "People Associate", "hr", "st-hr", "e27", "B1", 560_000, "2025-04-07", "Bengaluru"],
];

function emailFor(name: string, companyId: string): string {
  return `${name.toLowerCase().replace(/[^a-z ]/g, "").trim().replace(/\s+/g, ".")}@${domainOf[companyId]}`;
}

export const employees: Employee[] = rows.map(
  ([id, name, title, jobFamily, departmentId, managerId, bandId, salary, joinDate, location, isHR]) => {
    const companyId = companyOf[departmentId];
    return {
      id,
      name,
      email: emailFor(name, companyId),
      title,
      jobFamily,
      companyId,
      departmentId,
      managerId,
      bandId,
      salary,
      joinDate,
      location,
      status: "active",
      ...(isHR ? { isHR: true } : {}),
    };
  },
);

/** Remaining leave balances for the current year. e05 is deliberately low on annual leave (auto-reject demo). */
export const leaveBalances: Record<string, LeaveBalances> = {
  e01: { annual: 12, sick: 9, casual: 4 },
  e02: { annual: 9, sick: 8, casual: 3 },
  e03: { annual: 11, sick: 10, casual: 5 },
  e04: { annual: 14, sick: 8, casual: 5 },
  e05: { annual: 1, sick: 6, casual: 2 },
  e06: { annual: 7, sick: 10, casual: 6 },
  e07: { annual: 15, sick: 7, casual: 4 },
  e08: { annual: 16, sick: 9, casual: 6 },
  e09: { annual: 5, sick: 4, casual: 1 },
  e10: { annual: 10, sick: 10, casual: 3 },
  e11: { annual: 18, sick: 10, casual: 6 },
  e12: { annual: 6, sick: 7, casual: 2 },
  e13: { annual: 13, sick: 9, casual: 5 },
  e14: { annual: 8, sick: 5, casual: 4 },
  e15: { annual: 17, sick: 10, casual: 6 },
  e16: { annual: 4, sick: 8, casual: 3 },
  e17: { annual: 12, sick: 6, casual: 5 },
  e18: { annual: 18, sick: 10, casual: 6 },
  e19: { annual: 3, sick: 2, casual: 0 },
  e20: { annual: 11, sick: 9, casual: 4 },
  e21: { annual: 16, sick: 10, casual: 6 },
  e22: { annual: 9, sick: 7, casual: 3 },
  e23: { annual: 14, sick: 10, casual: 5 },
  e24: { annual: 2, sick: 8, casual: 2 },
  e25: { annual: 10, sick: 6, casual: 4 },
  e26: { annual: 8, sick: 9, casual: 5 },
  e27: { annual: 13, sick: 10, casual: 6 },
  e28: { annual: 15, sick: 8, casual: 4 },
  e29: { annual: 12, sick: 10, casual: 6 },
  e30: { annual: 18, sick: 10, casual: 6 },
};
