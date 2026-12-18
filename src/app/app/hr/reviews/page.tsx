import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { ReviewsPage } from "@/components/hr/ReviewsPage";

export const metadata: Metadata = { title: "Reviews · HR" };

export default function Page() {
  return (
    <ClientArea>
      <ReviewsPage />
    </ClientArea>
  );
}
