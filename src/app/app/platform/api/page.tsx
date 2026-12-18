import type { Metadata } from "next";
import { ApiDocs } from "@/components/platform/ApiDocs";

export const metadata: Metadata = { title: "API & keys · Platform" };

export default function Page() {
  return <ApiDocs />;
}
