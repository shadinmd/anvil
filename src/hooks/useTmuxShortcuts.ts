import { useEffect } from "react";
import { useTerminalStore } from "../store";

export const useTmuxShortcuts = () => {
  const {
    setCommandMode,
    setFuzzyPickerConfig,
    splitPane,
    closePane,
    addWindow,
    setNewProjectModalOpen,
    switchWindow,
    switchProject,
  } = useTerminalStore.getState();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const state = useTerminalStore.getState();
      const { projects, activeProjectId, isCommandMode } = state;
      const activeProject = projects.find((p) => p.id === activeProjectId);
      const activePaneId = activeProject?.activePaneId;

      // 1. PREFIX CAPTURE (Ctrl+Space or Cmd+Space)
      // This MUST happen first to prevent other logic from stealing the first half of the sequence
      if ((e.metaKey || e.ctrlKey) && e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        setCommandMode(!isCommandMode);
        return;
      }

      // 2. GLOBAL SHORTCUTS (Always work if project is active, no prefix needed)
      if (activeProject && e.metaKey && e.key >= "1" && e.key <= "9") {
        const index = parseInt(e.key) - 1;
        if (activeProject.windows[index]) {
          e.preventDefault();
          e.stopPropagation();
          switchWindow(activeProject.windows[index].id);
          setCommandMode(false);
          return;
        }
      }

      // 3. COMMAND MODE ACTIONS (isCommandMode is true)
      if (isCommandMode) {
        if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;

        e.preventDefault();
        e.stopPropagation();
        setCommandMode(false);

        if (e.key === " ") {
          if (projects.length > 0) {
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
          }
          return;
        }

        if (e.key === "N") {
          setNewProjectModalOpen(true);
          return;
        }

        if (activeProject && e.key === "c") {
          setFuzzyPickerConfig({
            placeholder: "New window type...",
            items: [
              {
                id: "terminal",
                name: "New Terminal Window",
                type: "action",
                icon: "󰆍",
              },
              { id: "vim", name: "New Vim Window", type: "action", icon: "󰿏" },
              {
                id: "editor",
                name: "New Editor Window",
                type: "action",
                icon: "󰿏",
              },
            ],
            searchKeys: ["name"],
            onSelect: (item) => {
              if (item.type === "action") {
                addWindow(item.id as "terminal" | "vim" | "editor");
              }
            },
          });
          return;
        }

        if (!activeProject) return;

        switch (e.key) {
          case "%":
            if (activePaneId) splitPane(activePaneId, "horizontal");
            break;
          case '"':
            if (activePaneId) splitPane(activePaneId, "vertical");
            break;
          case "x":
            if (activePaneId) closePane(activePaneId);
            break;
          case "n": {
            const currentIndex = activeProject.windows.findIndex(
              (w) => w.id === activeProject.activeWindowId,
            );
            const nextIndex = (currentIndex + 1) % activeProject.windows.length;
            switchWindow(activeProject.windows[nextIndex].id);
            break;
          }
          case "p": {
            const currentIndex = activeProject.windows.findIndex(
              (w) => w.id === activeProject.activeWindowId,
            );
            const prevIndex =
              (currentIndex - 1 + activeProject.windows.length) %
              activeProject.windows.length;
            switchWindow(activeProject.windows[prevIndex].id);
            break;
          }
        }
        return;
      }

      // 4. STARTUP SCREEN ACTIONS (Work WITHOUT prefix only when no project active)
      if (!activeProject) {
        // MUST NOT have any modifiers (Ctrl/Cmd) to trigger these
        if (e.ctrlKey || e.metaKey || e.altKey) return;

        if (e.key === "N") {
          e.preventDefault();
          e.stopPropagation();
          setNewProjectModalOpen(true);
          return;
        }
        if (e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          if (projects.length > 0) {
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
          }
          return;
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, []);

  return { isCommandMode: useTerminalStore((state) => state.isCommandMode) };
};
