import { Outlet } from "react-router-dom";
import { Sidebar } from "../components/sidebar/Sidebar";
import { TopBar } from "../components/ui/TopBar";

export function AdminLayout() {
  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden vx-grid">
        <TopBar />
        <main className="vx-main min-h-0 flex-1 overflow-y-auto overflow-x-hidden"><Outlet /></main>
      </div>
    </div>
  );
}
