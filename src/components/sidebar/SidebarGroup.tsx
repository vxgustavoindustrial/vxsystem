import type { ReactNode } from "react";

export interface SidebarGroupProps {
  label: string;
  children: ReactNode;
}

export function SidebarGroup({ label, children }: SidebarGroupProps) {
  return (
    <section className="mb-4 last:mb-0">
      <h4 className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">{label}</h4>
      <div className="space-y-0.5">{children}</div>
    </section>
  );
}
