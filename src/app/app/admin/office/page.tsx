import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { Office } from "@/components/office/Office";

export const metadata: Metadata = { title: "Agent Office · Admin" };

export default function Page() {
  return (
    <ClientArea>
      <Office />
    </ClientArea>
  );
}
