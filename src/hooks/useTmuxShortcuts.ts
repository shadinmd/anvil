import { useEffect, useState } from "react";
import { useTerminalStore } from "../store";

export const useTmuxShortcuts = () => {
  const [waitingForCommand, setWaitingForCommand] = useState(false);
  const activePaneId = useTerminalStore((state) => state.activePaneId);
  const splitPane = useTerminalStore((state) => state.splitPane);
  const closePane = useTerminalStore((state) => state.closePane);
  const addWindow = useTerminalStore((state) => state.addWindow);
  const switchWindow = useTerminalStore((state) => state.switchWindow);
  const project = useTerminalStore((state) => state.project);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Direct Cmd+1-9 window switching (always active)
      if (e.metaKey && e.key >= "1" && e.key <= "9") {
        const index = parseInt(e.key) - 1;
        if (project.windows[index]) {
          e.preventDefault();
          e.stopPropagation();
          switchWindow(project.windows[index].id);
          setWaitingForCommand(false);
          return;
        }
      }

      if (!waitingForCommand) {
        if ((e.metaKey || e.ctrlKey) && e.key === "b") {
          e.preventDefault();
          e.stopPropagation();
          setWaitingForCommand(true);
        }
        return;
      }

      if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;

      e.preventDefault();
      e.stopPropagation();
      setWaitingForCommand(false);

      switch (e.key) {
        case "%": // Vertical split
          if (activePaneId) splitPane(activePaneId, "horizontal");
          break;
        case '"': // Horizontal split
          if (activePaneId) splitPane(activePaneId, "vertical");
          break;
        case "x": // Close pane
          if (activePaneId) closePane(activePaneId);
          break;
        case "c": // New Editor Window
          addWindow("editor");
          break;
        case "t": // New Terminal Window
          addWindow("terminal");
          break;
        case "n": {
          // Next Window
          const currentIndex = project.windows.findIndex(
            (w) => w.id === project.activeWindowId,
          );
          const nextIndex = (currentIndex + 1) % project.windows.length;
          switchWindow(project.windows[nextIndex].id);
          break;
        }
        case "p": {
          // Previous Window
          const currentIndex = project.windows.findIndex(
            (w) => w.id === project.activeWindowId,
          );
          const prevIndex =
            (currentIndex - 1 + project.windows.length) %
            project.windows.length;
          switchWindow(project.windows[prevIndex].id);
          break;
        }
        default:
          break;
      }
    };

    // Use capture phase to intercept before terminal
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [
    waitingForCommand,
    activePaneId,
    splitPane,
    closePane,
    addWindow,
    switchWindow,
    project,
  ]);

  return { waitingForCommand };
};
