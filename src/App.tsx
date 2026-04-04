import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import PaneRenderer from "./components/PaneRenderer";
import StatusBar from "./components/StatusBar";
import FuzzyPicker from "./components/FuzzyPicker";
import NewProjectModal from "./components/NewProjectModal";
import StartupScreen from "./components/StartupScreen";
import { useTerminalStore } from "./store";
import { useTmuxShortcuts } from "./hooks/useTmuxShortcuts";
import { cn } from "./lib/utils";

const App = () => {
  const appWindow = getCurrentWindow();
  appWindow.setTheme("dark");

  const projects = useTerminalStore((state) => state.projects);
  const activeProjectId = useTerminalStore((state) => state.activeProjectId);
  const hasInitialized = useTerminalStore((state) => state.hasInitialized);
  const activeProject = projects.find((p) => p.id === activeProjectId);
  const activePaneId = activeProject?.activePaneId;
  const setActivePane = useTerminalStore((state) => state.setActivePane);
  const fuzzyPickerConfig = useTerminalStore(
    (state) => state.fuzzyPickerConfig,
  );
  const setFuzzyPickerConfig = useTerminalStore(
    (state) => state.setFuzzyPickerConfig,
  );

  const activeWindow = activeProject?.windows.find(
    (w) => w.id === activeProject.activeWindowId,
  );

  useEffect(() => {
    useTerminalStore.getState().initialize();
  }, []);

  useTmuxShortcuts();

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
    <main className="bg-[#080808] h-screen w-screen overflow-hidden flex flex-col box-border p-2 gap-2">
      {!hasInitialized ? (
        <div className="flex-1 bg-[#080808]" />
      ) : activeProject ? (
        <>
          <div className="flex-1 w-full min-h-0 relative">
            {activeWindow && <PaneRenderer node={activeWindow.rootPane} />}
          </div>
          <StatusBar />
        </>
      ) : (
        <StartupScreen />
      )}

      <NewProjectModal />

      {fuzzyPickerConfig && (
        <FuzzyPicker
          isOpen={true}
          onClose={() => setFuzzyPickerConfig(null)}
          items={fuzzyPickerConfig.items}
          searchKeys={fuzzyPickerConfig.searchKeys as any}
          onSelect={(item) => {
            fuzzyPickerConfig.onSelect(item);
            setFuzzyPickerConfig(null);
          }}
          placeholder={fuzzyPickerConfig.placeholder}
          renderItem={(item, isSelected, highlight) => {
            if (fuzzyPickerConfig.renderItem) {
              return fuzzyPickerConfig.renderItem(item, isSelected, highlight);
            }
            return (
              <div className="flex items-center justify-between w-full">
                <div className="flex items-center gap-3">
                  {item.icon && <span className="opacity-40">{item.icon}</span>}
                  <span>{item.name}</span>
                </div>
                <span
                  className={cn(
                    "text-[9px] uppercase px-1.5 py-0.5 rounded border",
                    isSelected
                      ? "border-blue-400/30 bg-blue-400/10"
                      : "border-white/5 bg-white/5 text-zinc-500",
                  )}
                >
                  {item.type}
                </span>
              </div>
            );
          }}
        />
      )}
    </main>
  );
};

export default App;
