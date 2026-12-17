import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { LeaveForm } from "@/components/employee/LeaveForm";

export const metadata: Metadata = { title: "Apply for leave · No-touch HR" };

export default function Page() {
  return (
    <ClientArea>
      <LeaveForm />
    </ClientArea>
  );
}
