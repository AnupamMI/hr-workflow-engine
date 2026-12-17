import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { InterviewRoom } from "@/components/hiring/InterviewRoom";

export const metadata: Metadata = { title: "Interview · No-touch HR" };

export default function Page() {
  return (
    <ClientArea>
      <InterviewRoom />
    </ClientArea>
  );
}
