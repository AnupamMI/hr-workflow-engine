import { PortalLayout } from "@/components/portal/PortalLayout";

export default function Layout({ children }: LayoutProps<"/app/hr">) {
  return <PortalLayout portal="hr">{children}</PortalLayout>;
}
