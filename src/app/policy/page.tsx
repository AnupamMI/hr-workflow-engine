import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { PolicyStudio } from "@/components/policy/PolicyStudio";

export const metadata: Metadata = { title: "Policy" };

export default function Page() {
  return (
    <ClientArea>
      <PolicyStudio />
    </ClientArea>
  );
}
