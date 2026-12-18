import { PortalLayout } from "@/components/portal/PortalLayout";

export default function Layout({ children }: LayoutProps<"/app/employee">) {
  return <PortalLayout portal="employee">{children}</PortalLayout>;
}
