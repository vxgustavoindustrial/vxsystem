import { Moon, Sun, Monitor } from "lucide-react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const options = [{ value:"light", label:"Tema claro", Icon:Sun }, {value:"dark", label:"Tema escuro", Icon:Moon}, {value:"system", label:"Tema do sistema", Icon:Monitor}];
  return (
    <div className="inline-flex items-center gap-0.5 rounded-md border bg-card p-0.5" role="group" aria-label="Tema da interface">
      {options.map(({value,label,Icon}) => <button key={value} type="button" title={label} aria-label={label} aria-pressed={theme===value} onClick={()=>setTheme(value)} className={cn("flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",theme===value && "bg-secondary text-foreground")}><Icon className="h-3.5 w-3.5"/></button>)}
    </div>
  );
}
