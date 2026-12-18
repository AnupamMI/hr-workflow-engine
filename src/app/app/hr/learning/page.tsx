import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { LearningPage } from "@/components/talent/LearningPage";

export const metadata: Metadata = { title: "Learning · HR" };

export default function Page() {
  return (
    <ClientArea>
      <LearningPage />
    </ClientArea>
  );
}
