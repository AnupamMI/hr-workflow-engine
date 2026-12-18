import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { LeaveForm } from "@/components/employee/LeaveForm";

export const metadata: Metadata = { title: "Apply for leave · Employee" };

export default function Page() {
  return (
    <ClientArea>
      <LeaveForm />
    </ClientArea>
  );
}
