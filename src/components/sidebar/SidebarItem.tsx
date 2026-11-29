import React, { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { cn } from "../../lib/utils";
import { ChevronDown } from "lucide-react";

export interface SidebarSubItem { label: string; href: string; }
export interface SidebarItemProps {
  icon: React.ElementType;
  label: string;
  href: string;
  isActive?: boolean;
  endDecorator?: React.ReactNode;
  onNavigate?: () => void;
  disabled?: boolean;
  subItems?: SidebarSubItem[];
}

export function SidebarItem({ icon: Icon, label, href, isActive, endDecorator, onNavigate, disabled, subItems }: SidebarItemProps) {
  const location = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const active = isActive ?? ((href === "/admin" || href === "/client") ? location.pathname === href : location.pathname === href || location.pathname.startsWith(href + "/"));
  const hasSubItems = !!subItems?.length;
  const showSubItems = isOpen || !!subItems?.some(item => location.pathname + location.search === item.href || location.pathname === item.href.split("?")[0]);
  if (disabled) return <div className="vx-nav-item cursor-not-allowed opacity-50" aria-disabled="true"><Icon className="h-4 w-4 shrink-0"/><span className="flex-1 truncate">{label}</span></div>;
  return (
    <div>
      <NavLink to={href} end={href === "/admin" || href === "/client"} data-active={active} className="vx-nav-item" onClick={() => { if (hasSubItems) setIsOpen(true); onNavigate?.(); }}>
        <Icon className="h-4 w-4 shrink-0"/>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {hasSubItems && <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform", showSubItems && "rotate-180")} />}
        {!hasSubItems && endDecorator}
      </NavLink>
      {hasSubItems && showSubItems && <div className="ml-4 border-l pl-2">
        {subItems?.map(sub => <NavLink key={sub.href} to={sub.href} data-active={location.pathname + location.search === sub.href} onClick={onNavigate} className="vx-nav-item text-xs">{sub.label}</NavLink>)}
      </div>}
    </div>
  );
}
