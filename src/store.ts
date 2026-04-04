import { create } from "zustand";
import { v4 as uuidv4 } from "uuid";
import { invoke } from "@tauri-apps/api/core";

import { PaneNode } from "./types/PaneNode";
import { Project } from "./types/Project";
import { TerminalState } from "./types/TerminalState";

export const useTerminalStore = create<TerminalState>((set) => ({
  projects: [],
  activeProjectId: "",
  hasInitialized: false,
  isCommandMode: false,
  fuzzyPickerConfig: null,
  isNewProjectModalOpen: false,

  setCommandMode: (isCommandMode) => set({ isCommandMode }),
  setFuzzyPickerConfig: (config) => set({ fuzzyPickerConfig: config }),
  setNewProjectModalOpen: (open) => set({ isNewProjectModalOpen: open }),

  initialize: async () => {
    try {
      const projectsJson = await invoke<string>("load_projects");
      const data = JSON.parse(projectsJson);
      if (data && Array.isArray(data.projects)) {
        set({
          projects: data.projects,
          activeProjectId: data.activeProjectId || "",
          hasInitialized: true,
        });
      } else {
        set({ hasInitialized: true });
      }
    } catch (e) {
      console.error("Failed to initialize store from disk:", e);
      set({ hasInitialized: true });
    }
  },

  updateEditorState: (paneId, editorState) => {
    set((state) => {
      const projectIndex = state.projects.findIndex(
        (p) => p.id === state.activeProjectId,
      );
      if (projectIndex === -1) return state;

      const newProjects = JSON.parse(
        JSON.stringify(state.projects),
      ) as Project[];
      const project = newProjects[projectIndex];

      project.editorStates[paneId] = {
        ...(project.editorStates[paneId] || {
          filePath: null,
          showExplorer: true,
          showLspStats: false,
        }),
        ...editorState,
      };

      return { projects: newProjects };
    });
  },

  createNewProject: (name, path) => {
    const rootPaneId = uuidv4();
    const windowId = uuidv4();
    const newProject: Project = {
      id: uuidv4(),
      name,
      path,
      activeWindowId: windowId,
      activePaneId: rootPaneId,
      editorStates: {},
      windows: [
        {
          id: windowId,
          name: "Window 1",
          type: "terminal",
          rootPane: {
            id: rootPaneId,
            type: "terminal",
          },
        },
      ],
    };
    set((state) => ({
      projects: [...state.projects, newProject],
      activeProjectId: newProject.id,
      isNewProjectModalOpen: false,
    }));
  },

  switchProject: (projectId) => {
    set((state) => {
      const project = state.projects.find((p) => p.id === projectId);
      if (!project) return state;

      const activeWindowId = project.activeWindowId;
      const window =
        project.windows.find((w) => w.id === activeWindowId) ||
        project.windows[0];

      let firstPaneId: string | null = null;
      if (window) {
        const findFirst = (node: PaneNode) => {
          if (node.type === "terminal") {
            firstPaneId = node.id;
            return;
          }
          if (node.children.length > 0) findFirst(node.children[0]);
        };
        findFirst(window.rootPane);
      }

      return {
        activeProjectId: projectId,
        activePaneId: firstPaneId,
      };
    });
  },

  setActivePane: (id) => {
    set((state) => {
      const projectIndex = state.projects.findIndex(
        (p) => p.id === state.activeProjectId,
      );
      if (projectIndex === -1) return state;

      const newProjects = JSON.parse(
        JSON.stringify(state.projects),
      ) as Project[];
      newProjects[projectIndex].activePaneId = id;

      return { projects: newProjects };
    });
  },

  splitPane: (paneId, direction) => {
    set((state) => {
      const projectIndex = state.projects.findIndex(
        (p) => p.id === state.activeProjectId,
      );
      if (projectIndex === -1) return state;

      const newProjects = JSON.parse(
        JSON.stringify(state.projects),
      ) as Project[];
      const project = newProjects[projectIndex];
      const windowIndex = project.windows.findIndex(
        (w) => w.id === project.activeWindowId,
      );
      if (windowIndex === -1) return state;

      const window = project.windows[windowIndex];
      let newPaneId: string | null = null;

      const splitNode = (node: PaneNode): PaneNode => {
        if (node.type === "terminal") {
          if (node.id === paneId) {
            newPaneId = uuidv4();
            return {
              id: uuidv4(),
              type: "split",
              direction,
              children: [
                { id: node.id, type: "terminal" },
                { id: newPaneId, type: "terminal" },
              ],
              sizes: [50, 50],
            };
          }
          return node;
        }

        const newChildren = node.children.map(splitNode);
        return {
          ...node,
          children: newChildren,
        };
      };

      window.rootPane = splitNode(window.rootPane);
      if (newPaneId) {
        project.activePaneId = newPaneId;
      }

      return { projects: newProjects };
    });
  },

  closePane: (paneId) => {
    invoke("close_pty", { paneId });
    set((state) => {
      const projectIndex = state.projects.findIndex(
        (p) => p.id === state.activeProjectId,
      );
      if (projectIndex === -1) return state;

      const newProjects = JSON.parse(
        JSON.stringify(state.projects),
      ) as Project[];
      const project = newProjects[projectIndex];
      const windowIndex = project.windows.findIndex(
        (w) => w.id === project.activeWindowId,
      );
      if (windowIndex === -1) return state;

      const window = project.windows[windowIndex];

      const removeNode = (node: PaneNode): PaneNode | null => {
        if (node.type === "terminal") {
          return node.id === paneId ? null : node;
        }

        const newChildren = node.children
          .map(removeNode)
          .filter((child): child is PaneNode => child !== null);

        if (newChildren.length === 0) return null;
        if (newChildren.length === 1) return newChildren[0];

        return {
          ...node,
          children: newChildren,
          sizes:
            newChildren.length === node.children.length
              ? node.sizes
              : new Array(newChildren.length).fill(100 / newChildren.length),
        };
      };

      const newRoot = removeNode(window.rootPane);

      if (!newRoot) {
        if (project.windows.length > 1) {
          project.windows.splice(windowIndex, 1);
          const prevIndex = windowIndex > 0 ? windowIndex - 1 : 0;
          const prevWindow = project.windows[prevIndex];
          project.activeWindowId = prevWindow.id;

          let firstId: string | null = null;
          const findFirst = (node: PaneNode) => {
            if (node.type === "terminal") {
              firstId = node.id;
              return;
            }
            if (node.children.length > 0) findFirst(node.children[0]);
          };
          findFirst(prevWindow.rootPane);
          project.activePaneId = firstId;
        } else {
          const freshPaneId = uuidv4();
          window.rootPane = { id: freshPaneId, type: "terminal" };
          project.activePaneId = freshPaneId;
        }
      } else {
        window.rootPane = newRoot;
        if (project.activePaneId === paneId) {
          let firstId: string | null = null;
          const findFirst = (node: PaneNode) => {
            if (node.type === "terminal") {
              firstId = node.id;
              return;
            }
            if (node.children.length > 0) findFirst(node.children[0]);
          };
          findFirst(newRoot);
          project.activePaneId = firstId;
        }
      }

      return { projects: newProjects };
    });
  },

  addWindow: (type) => {
    set((state) => {
      const projectIndex = state.projects.findIndex(
        (p) => p.id === state.activeProjectId,
      );
      if (projectIndex === -1) return state;

      const newProjects = JSON.parse(
        JSON.stringify(state.projects),
      ) as Project[];
      const project = newProjects[projectIndex];
      const windowId = uuidv4();
      const rootPaneId = uuidv4();
      project.windows.push({
        id: windowId,
        name:
          type === "vim"
            ? `Vim ${project.windows.length + 1}`
            : type === "editor"
              ? `Editor ${project.windows.length + 1}`
              : `Window ${project.windows.length + 1}`,
        type,
        rootPane: { id: rootPaneId, type: "terminal" },
      });
      project.activeWindowId = windowId;
      project.activePaneId = rootPaneId;
      return { projects: newProjects };
    });
  },

  switchWindow: (windowId) => {
    set((state) => {
      const projectIndex = state.projects.findIndex(
        (p) => p.id === state.activeProjectId,
      );
      if (projectIndex === -1) return state;

      const newProjects = JSON.parse(
        JSON.stringify(state.projects),
      ) as Project[];
      const project = newProjects[projectIndex];
      project.activeWindowId = windowId;
      const window = project.windows.find((w) => w.id === windowId);
      let firstPaneId: string | null = null;
      const findFirst = (node: PaneNode) => {
        if (node.type === "terminal") {
          firstPaneId = node.id;
          return;
        }
        if (node.children.length > 0) findFirst(node.children[0]);
      };
      if (window) findFirst(window.rootPane);
      project.activePaneId = firstPaneId;
      return { projects: newProjects };
    });
  },

  setWindowType: (windowId, type) => {
    set((state) => {
      const projectIndex = state.projects.findIndex(
        (p) => p.id === state.activeProjectId,
      );
      if (projectIndex === -1) return state;

      const newProjects = JSON.parse(
        JSON.stringify(state.projects),
      ) as Project[];
      const project = newProjects[projectIndex];
      const window = project.windows.find((w) => w.id === windowId);
      if (window) window.type = type;
      return { projects: newProjects };
    });
  },

  focusDirection: (direction) => {
    set((state) => {
      const projectIndex = state.projects.findIndex(
        (p) => p.id === state.activeProjectId,
      );
      if (projectIndex === -1) return state;

      const newProjects = JSON.parse(
        JSON.stringify(state.projects),
      ) as Project[];
      const project = newProjects[projectIndex];
      const window = project.windows.find(
        (w) => w.id === project.activeWindowId,
      );
      if (!window || !project.activePaneId) return state;

      // Map terminals to virtual 2D space
      type Rect = { id: string; x: number; y: number; w: number; h: number };
      const rects: Rect[] = [];

      const calculateRects = (
        node: PaneNode,
        x: number,
        y: number,
        w: number,
        h: number,
      ) => {
        if (node.type === "terminal") {
          rects.push({ id: node.id, x, y, w, h });
        } else {
          let currentPos = node.direction === "horizontal" ? x : y;
          node.children.forEach((child, i) => {
            const size = node.sizes[i] ?? 100 / node.children.length;
            const childW =
              node.direction === "horizontal" ? (w * size) / 100 : w;
            const childH = node.direction === "vertical" ? (h * size) / 100 : h;
            const childX = node.direction === "horizontal" ? currentPos : x;
            const childY = node.direction === "vertical" ? currentPos : y;
            calculateRects(child, childX, childY, childW, childH);
            currentPos += node.direction === "horizontal" ? childW : childH;
          });
        }
      };

      calculateRects(window.rootPane, 0, 0, 100, 100);

      const activeRect = rects.find((r) => r.id === project.activePaneId);
      if (!activeRect) return state;

      // Find best candidate based on direction
      let bestCandidateId: string | null = null;
      let minDistance = Infinity;

      const activeCenterX = activeRect.x + activeRect.w / 2;
      const activeCenterY = activeRect.y + activeRect.h / 2;

      rects.forEach((r) => {
        if (r.id === activeRect.id) return;

        const targetCenterX = r.x + r.w / 2;
        const targetCenterY = r.y + r.h / 2;

        let isPossible = false;
        switch (direction) {
          case "h": // Left
            isPossible = targetCenterX < activeCenterX;
            break;
          case "l": // Right
            isPossible = targetCenterX > activeCenterX;
            break;
          case "k": // Up
            isPossible = targetCenterY < activeCenterY;
            break;
          case "j": // Down
            isPossible = targetCenterY > activeCenterY;
            break;
        }

        if (isPossible) {
          const dist =
            Math.abs(targetCenterX - activeCenterX) +
            Math.abs(targetCenterY - activeCenterY);

          const secondaryDist =
            direction === "h" || direction === "l"
              ? Math.abs(targetCenterY - activeCenterY)
              : Math.abs(targetCenterX - activeCenterX);

          const totalScore = dist + secondaryDist * 2;

          if (totalScore < minDistance) {
            minDistance = totalScore;
            bestCandidateId = r.id;
          }
        }
      });

      if (bestCandidateId) {
        project.activePaneId = bestCandidateId;
        return { projects: newProjects };
      }

      return state;
    });
  },
}));

// Subscribe to store changes and save to disk
useTerminalStore.subscribe((state) => {
  const { projects, activeProjectId } = state;
  const data = JSON.stringify({ projects, activeProjectId });
  invoke("save_projects", { projectsJson: data }).catch((e) => {
    console.error("Failed to save projects to disk:", e);
  });
});
