// Each public page fades in on navigation (CSS only; off for reduced motion).
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-in">{children}</div>;
}
