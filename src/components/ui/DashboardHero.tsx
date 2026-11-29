import { Mail, Building2, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { ElementType } from "react";
import { useAuth } from "@/hooks/useAuth";

export function DashboardHero({ label, title, description }: { label: string; title: string; description: string }) {
  const { profile } = useAuth();
  return (
    <header className="vx-hero">
      <span className="w-fit rounded-full border bg-secondary px-2.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-foreground">{label}</span>
      <div>
        <h1 className="break-words text-[28px] font-bold leading-tight tracking-tight sm:text-[36px]">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {profile?.email && <span className="vx-chip"><Mail className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{profile.email}</span></span>}
        <span className="vx-chip"><Building2 className="h-3.5 w-3.5 shrink-0" /> VX Industrial</span>
      </div>
    </header>
  );
}

export function DashboardAction({ title, description, icon: Icon, href }: {title:string; description:string; icon:ElementType; href:string}) {
  return (
    <Link to={href} className="vx-action-card">
      <span className="vx-action-icon"><Icon className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{title}</span><span className="mt-1 block text-xs text-muted-foreground">{description}</span></span>
      <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}
