import { useTerminalStore } from "../store";
import { cn } from "../lib/utils";

const StatusBar = () => {
  const projects = useTerminalStore((state) => state.projects);
  const activeProjectId = useTerminalStore((state) => state.activeProjectId);
  const switchWindow = useTerminalStore((state) => state.switchWindow);
  const setFuzzyPickerConfig = useTerminalStore((state) => state.setFuzzyPickerConfig);
  const switchProject = useTerminalStore((state) => state.switchProject);

  const activeProject = projects.find((p) => p.id === activeProjectId);
  const activeWindow = activeProject?.windows.find(
    (w) => w.id === activeProject.activeWindowId,
  );
  const isCommandMode = useTerminalStore((state) => state.isCommandMode);

  if (!activeProject) return null;

  return (
    <div className="shrink-0">
      <div className="h-8 bg-zinc-900/80 backdrop-blur-sm text-zinc-400 text-xs flex items-center px-4 font-mono rounded-lg border border-white/5 shadow-2xl">
        <div className="flex-1 flex items-center gap-4 overflow-x-auto no-scrollbar">
          <span className="text-blue-400 font-bold shrink-0"> ANVIL</span>
          <span className="opacity-40 shrink-0">|</span>
          <button
            onClick={() => {
              setFuzzyPickerConfig({
                placeholder: "Switch project...",
                items: projects.map((p) => ({
                  id: p.id,
                  name: p.name,
                  type: "project",
                  icon: "󰄲",
                })),
                searchKeys: ["name", "type"],
                onSelect: (item) => switchProject(item.id),
              });
            }}
            className="shrink-0 hover:text-blue-400 transition-colors cursor-pointer font-bold"
          >
            {activeProject.name}
          </button>
          <span className="opacity-40 shrink-0">|</span>
          <div className="flex items-center gap-2">
            {activeProject.windows.map((win) => (
              <button
                key={win.id}
                onClick={() => switchWindow(win.id)}
                className={cn(
                  "px-2 py-0.5 rounded transition-colors whitespace-nowrap flex items-center gap-1.5",
                  win.id === activeProject.activeWindowId
                    ? "text-blue-400 font-bold bg-blue-400/10"
                    : "text-zinc-500 hover:text-zinc-300 hover:bg-white/5",
                )}
              >
                <span>{win.name}</span>
                <span className="opacity-40 font-normal text-[10px]">
                  {win.type === "vim" || win.type === "editor" ? "󰿏" : "󰆍"}
                </span>
              </button>
            ))}
          </div>
          <span className="opacity-40 shrink-0">|</span>
          <span className="shrink-0">{activeWindow?.type}</span>
        </div>
        {isCommandMode && (
          <div className="flex items-center gap-2 shrink-0 ml-4">
            <div className="w-2 h-2 rounded-full bg-yellow-500 animate-pulse" />
            <span className="text-yellow-500 font-bold uppercase tracking-tighter">
              Command Mode
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default StatusBar;
