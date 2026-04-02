import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import PaneRenderer from "./components/PaneRenderer";
import { useTerminalStore } from "./store";
import { useTmuxShortcuts } from "./hooks/useTmuxShortcuts";
import { cn } from "./lib/utils";

const App = () => {
  const appWindow = getCurrentWindow();
  appWindow.setTheme("dark");

  const project = useTerminalStore((state) => state.project);
  const activePaneId = useTerminalStore((state) => state.activePaneId);
  const setActivePane = useTerminalStore((state) => state.setActivePane);
  const switchWindow = useTerminalStore((state) => state.switchWindow);
  const activeWindow = project.windows.find(
    (w) => w.id === project.activeWindowId,
  );

  const { waitingForCommand } = useTmuxShortcuts();

  useEffect(() => {
    if (
      !activePaneId &&
      activeWindow &&
      activeWindow.rootPane.type === "terminal"
    ) {
      setActivePane(activeWindow.rootPane.id);
    }
  }, [activePaneId, activeWindow, setActivePane]);

  return (
    <main className="bg-black h-screen w-screen overflow-hidden flex flex-col p-2 pt-0 box-border">
      <div className="flex-1 w-full min-h-0 relative">
        {activeWindow && <PaneRenderer node={activeWindow.rootPane} />}
      </div>

      <div className="shrink-0 mt-2 h-8 bg-zinc-900/80 backdrop-blur-sm text-zinc-400 text-xs flex items-center px-4 font-mono rounded-lg border border-white/5 shadow-2xl">
        <div className="flex-1 flex items-center gap-4 overflow-x-auto no-scrollbar">
          <span className="text-blue-400 font-bold shrink-0"> ANVIL</span>
          <span className="opacity-40 shrink-0">|</span>
          <span className="shrink-0">{project.name}</span>
          <span className="opacity-40 shrink-0">|</span>
          <div className="flex items-center gap-2">
            {project.windows.map((win) => (
              <button
                key={win.id}
                onClick={() => switchWindow(win.id)}
                className={cn(
                  "px-2 py-0.5 rounded transition-colors whitespace-nowrap flex items-center gap-1.5",
                  win.id === project.activeWindowId
                    ? "text-blue-400 font-bold bg-blue-400/10"
                    : "text-zinc-500 hover:text-zinc-300 hover:bg-white/5",
                )}
              >
                <span>{win.name}</span>
                <span className="opacity-40 font-normal text-[10px]">
                  {win.type === "editor" ? "󰿏" : "󰆍"}
                </span>
              </button>
            ))}
          </div>
          <span className="opacity-40 shrink-0">|</span>
          <span className="shrink-0">{activeWindow?.type}</span>
        </div>
        {waitingForCommand && (
          <div className="flex items-center gap-2 shrink-0 ml-4">
            <div className="w-2 h-2 rounded-full bg-yellow-500 animate-pulse" />
            <span className="text-yellow-500 font-bold uppercase tracking-tighter">
              Command Mode
            </span>
          </div>
        )}
      </div>
    </main>
  );
};

export default App;
