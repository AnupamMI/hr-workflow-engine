import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { AttendancePage } from "@/components/workforce/AttendancePage";

export const metadata: Metadata = { title: "Attendance · Employee" };

export default function Page() {
  return (
    <ClientArea>
      <AttendancePage />
    </ClientArea>
  );
}
