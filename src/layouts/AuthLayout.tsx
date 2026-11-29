import { Outlet } from "react-router-dom";

export function AuthLayout() {
  return (
    <div className="vx-grid flex min-h-dvh items-center justify-center px-4 py-8">
      <div className="w-full max-w-md">
        <div className="rounded-lg border bg-card p-6 sm:p-8"><Outlet /></div>
        <p className="mt-5 text-center text-xs text-muted-foreground">© {new Date().getFullYear()} VX Industrial — Plataforma de Onboarding</p>
      </div>
    </div>
  );
}
