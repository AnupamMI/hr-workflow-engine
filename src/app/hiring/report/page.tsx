import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { CandidateReport } from "@/components/hiring/CandidateReport";

export const metadata: Metadata = { title: "Candidate report · No-touch HR" };

export default function Page() {
  return (
    <ClientArea>
      <CandidateReport />
    </ClientArea>
  );
}
