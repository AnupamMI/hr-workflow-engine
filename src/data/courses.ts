import type { JobFamily } from "@/lib/engine/types";

export interface Course {
  id: string;
  name: string;
}

/** Everyone gets these on joining. */
export const commonCourses: Course[] = [
  { id: "c-coc", name: "Code of Conduct" },
  { id: "c-infosec", name: "Information Security Basics" },
  { id: "c-posh", name: "POSH Awareness" },
];

export const coursesByJobFamily: Record<JobFamily, Course[]> = {
  engineering: [
    { id: "c-secure-code", name: "Secure Coding Practices" },
    { id: "c-eng-onboard", name: "Engineering Onboarding: Stack & Tooling" },
  ],
  product: [
    { id: "c-pm-discovery", name: "Product Discovery Fundamentals" },
    { id: "c-data-101", name: "Working with Data 101" },
  ],
  operations: [{ id: "c-ops-excellence", name: "Operational Excellence" }],
  sales: [
    { id: "c-sales-playbook", name: "Sales Playbook" },
    { id: "c-crm", name: "CRM Essentials" },
  ],
  finance: [
    { id: "c-fin-controls", name: "Financial Controls & Compliance" },
    { id: "c-gst", name: "GST Basics" },
  ],
  hr: [
    { id: "c-labour-law", name: "Indian Labour Law Essentials" },
    { id: "c-data-privacy", name: "Employee Data Privacy" },
  ],
  support: [
    { id: "c-cx", name: "Customer Experience Excellence" },
    { id: "c-ticketing", name: "Ticketing & Escalations" },
  ],
};

/** Assigned on promotion into band B4 or above. */
export const managerCourses: Course[] = [{ id: "c-new-manager", name: "New Manager Essentials" }];
