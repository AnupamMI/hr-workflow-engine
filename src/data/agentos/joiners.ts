// SYNTHETIC joiners HR can start onboarding for (the two whose documents the SIMULATED reader knows).
export interface SampleJoiner {
  name: string;
  email: string;
  title: string;
  jobFamily: string;
  companyId: string;
  departmentId: string;
  managerId: string;
  bandId: string;
  salary: number;
  location: string;
}

export const SAMPLE_JOINERS: SampleJoiner[] = [
  { name: "Zoya Khan", email: "zoya.khan@example.test", title: "Backend Engineer", jobFamily: "engineering", companyId: "unicommerce", departmentId: "uc-prod", managerId: "e13", bandId: "B2", salary: 1_400_000, location: "Gurugram" },
  { name: "Arnav Sethi", email: "arnav.sethi@example.test", title: "Category Manager", jobFamily: "sales", companyId: "snapdeal", departmentId: "sd-cat", managerId: "e06", bandId: "B3", salary: 1_800_000, location: "New Delhi" },
];
