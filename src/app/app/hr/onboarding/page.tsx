import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { OnboardingPage } from "@/components/talent/OnboardingPage";

export const metadata: Metadata = { title: "Onboarding · HR" };

export default function Page() {
  return (
    <ClientArea>
      <OnboardingPage />
    </ClientArea>
  );
}
