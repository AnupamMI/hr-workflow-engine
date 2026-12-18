import { PortalLayout } from "@/components/portal/PortalLayout";

export default function Layout({ children }: LayoutProps<"/app/admin">) {
  return <PortalLayout portal="admin">{children}</PortalLayout>;
}
