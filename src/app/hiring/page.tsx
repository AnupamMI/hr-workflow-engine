import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { HiringBoard } from "@/components/hiring/HiringBoard";

export const metadata: Metadata = { title: "Hiring · No-touch HR" };

export default function Page() {
  return (
    <ClientArea>
      <HiringBoard />
    </ClientArea>
  );
}
