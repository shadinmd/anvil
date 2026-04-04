import { useTerminalStore } from "../store";
import { cn } from "../lib/utils";

const StartupScreen = () => {
  const setNewProjectModalOpen = useTerminalStore((state) => state.setNewProjectModalOpen);
  const setFuzzyPickerConfig = useTerminalStore((state) => state.setFuzzyPickerConfig);
  const projects = useTerminalStore((state) => state.projects);
  const switchProject = useTerminalStore((state) => state.switchProject);

  const actions = [
    {
      icon: "󰄲",
      label: "Open Project",
      shortcut: "Space",
      action: () => {
        setFuzzyPickerConfig({
          placeholder: "Switch project...",
          items: projects.map((p) => ({
            id: p.id,
            name: p.name,
            type: "project",
            icon: "󰄲",
          })),
          searchKeys: ["name"],
          onSelect: (item) => switchProject(item.id),
        });
      },
      disabled: projects.length === 0,
    },
    {
      icon: "󰙅",
      label: "New Project",
      shortcut: "Shift + N",
      action: () => setNewProjectModalOpen(true),
    },
    {
      icon: "󰆍",
      label: "Open Terminal",
      shortcut: "c -> terminal",
      action: () => {
        // Fallback or demo action
      },
      disabled: true,
    },
  ];

  return (
    <div className="flex-1 flex flex-col items-center justify-center bg-[#050505] font-mono">
      <div className="flex flex-col items-center gap-12 animate-in fade-in zoom-in-95 duration-700">
        {/* Logo Section */}
        <div className="flex flex-col items-center gap-4">
          <div className="w-24 h-24 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-5xl text-blue-400 shadow-[0_0_50px_-12px_rgba(59,130,246,0.5)]">
            
          </div>
          <h1 className="text-4xl font-black tracking-tighter text-white">
            ANVIL<span className="text-blue-500">.</span>
          </h1>
          <p className="text-zinc-500 text-xs uppercase tracking-[0.3em] font-bold">
            The Hardened Workspace
          </p>
        </div>

        {/* Actions Section */}
        <div className="grid grid-cols-1 gap-2 w-full max-w-sm">
          {actions.map((item) => (
            <button
              key={item.label}
              onClick={item.action}
              disabled={item.disabled}
              className={cn(
                "group flex items-center justify-between px-4 py-3 rounded-xl border transition-all duration-200 text-left",
                item.disabled
                  ? "opacity-20 grayscale cursor-not-allowed border-transparent"
                  : "bg-zinc-900/40 border-white/5 hover:border-blue-500/30 hover:bg-blue-500/5 cursor-pointer shadow-xl hover:shadow-blue-500/10",
              )}
            >
              <div className="flex items-center gap-4">
                <span
                  className={cn(
                    "text-xl",
                    item.disabled
                      ? "text-zinc-500"
                      : "text-blue-400 group-hover:scale-110 transition-transform",
                  )}
                >
                  {item.icon}
                </span>
                <span
                  className={cn(
                    "text-sm font-bold uppercase tracking-wider",
                    item.disabled
                      ? "text-zinc-600"
                      : "text-zinc-300 group-hover:text-blue-100",
                  )}
                >
                  {item.label}
                </span>
              </div>
              {!item.disabled && (
                <span className="text-[10px] text-zinc-600 font-bold bg-black/40 px-2 py-1 rounded-md border border-white/5 group-hover:border-blue-500/20 transition-colors">
                  {item.shortcut}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Projects List (if any) */}
        {projects.length > 0 && (
          <div className="flex flex-col gap-3 w-full max-w-sm mt-4 animate-in fade-in slide-in-from-bottom-4 duration-1000 delay-200">
            <div className="flex items-center gap-3 px-2">
              <div className="h-px flex-1 bg-white/5" />
              <span className="text-[9px] font-bold text-zinc-600 uppercase tracking-[0.2em]">
                Active Sessions
              </span>
              <div className="h-px flex-1 bg-white/5" />
            </div>
            <div className="flex flex-col gap-1.5">
              {projects.map((p) => (
                <button
                  key={p.id}
                  onClick={() => switchProject(p.id)}
                  className="flex items-center gap-3 px-4 py-2.5 rounded-lg bg-white/2 border border-white/5 hover:border-blue-500/20 hover:bg-blue-500/5 transition-all group text-left"
                >
                  <span className="text-zinc-600 group-hover:text-blue-400/60 transition-colors text-sm">
                    󰄲
                  </span>
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-zinc-400 group-hover:text-zinc-200 transition-colors">
                      {p.name}
                    </span>
                    <span className="text-[9px] text-zinc-600 font-mono truncate max-w-[200px]">
                      {p.path}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex flex-col items-center gap-2">
          <div className="h-px w-12 bg-white/5" />
          <p className="text-[10px] text-zinc-700 font-bold uppercase tracking-widest">
            v0.1.2 • Powered by Tauri & Rust
          </p>
        </div>
      </div>
    </div>
  );
};

export default StartupScreen;
