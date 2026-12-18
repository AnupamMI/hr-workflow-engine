// SYNTHETIC job opening and candidates for the Recruiter agent. Made-up people; no real CVs.
export interface JobOpening {
  id: string;
  title: string;
  departmentId: string;
  mustHave: string[];
  niceToHave: string[];
  minYears: number;
  /** Communication is assessed only when the job description lists it. */
  communicationRequired: boolean;
  description: string;
}

export interface Candidate {
  id: string;
  name: string;
  /** Skills the candidate CLAIMS on their profile (to be verified in the interview). */
  claimedSkills: string[];
  years: number;
  location: string;
  source: string;
}

export const JOBS: JobOpening[] = [
  {
    id: "JOB-1",
    title: "Backend Engineer (Uniware integrations)",
    departmentId: "uc-prod",
    mustHave: ["java", "postgres", "kubernetes"],
    niceToHave: ["kafka", "testing", "system design"],
    minYears: 3,
    communicationRequired: true,
    description: "Build and run order-sync integrations. Clear written communication with partner teams is required.",
  },
];

export const CANDIDATES: Candidate[] = [
  { id: "CAND-01", name: "Rhea Kapoor", claimedSkills: ["java", "postgres", "kubernetes", "kafka"], years: 5, location: "Gurugram", source: "Referral" },
  { id: "CAND-02", name: "Vivek Menon", claimedSkills: ["java", "postgres", "testing"], years: 4, location: "Bengaluru", source: "Job board" },
  { id: "CAND-03", name: "Sana Qureshi", claimedSkills: ["python", "postgres", "kubernetes", "system design"], years: 6, location: "Remote", source: "LinkedIn" },
  { id: "CAND-04", name: "Harsh Vardhan", claimedSkills: ["java", "kubernetes", "kafka", "testing", "system design"], years: 7, location: "Gurugram", source: "Referral" },
  { id: "CAND-05", name: "Ayesha Siddiqui", claimedSkills: ["javascript", "react"], years: 2, location: "Delhi", source: "Campus" },
  { id: "CAND-06", name: "Nikhil Jain", claimedSkills: ["java", "postgres"], years: 1, location: "Noida", source: "Job board" },
  { id: "CAND-07", name: "Priyanka Das", claimedSkills: ["java", "postgres", "kubernetes", "testing"], years: 3, location: "Remote", source: "Careers page" },
  { id: "CAND-08", name: "Omkar Patil", claimedSkills: ["go", "kubernetes", "kafka"], years: 4, location: "Pune", source: "LinkedIn" },
];
