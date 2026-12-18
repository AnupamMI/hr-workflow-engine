import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { LearningPage } from "@/components/talent/LearningPage";

export const metadata: Metadata = { title: "Learning · Employee" };

export default function Page() {
  return (
    <ClientArea>
      <LearningPage />
    </ClientArea>
  );
}
