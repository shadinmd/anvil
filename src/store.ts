import { create } from "zustand";
import { v4 as uuidv4 } from "uuid";
import { invoke } from "@tauri-apps/api/core";

export type PaneNode =
  | {
      id: string;
      type: "terminal";
    }
  | {
      id: string;
      type: "split";
      direction: "horizontal" | "vertical";
      children: PaneNode[];
      sizes: number[];
    };

export type Window = {
  id: string;
  name: string;
  type: "editor" | "terminal";
  rootPane: PaneNode;
};

export type Project = {
  id: string;
  name: string;
  path: string;
  windows: Window[];
  activeWindowId: string;
};

interface TerminalState {
  project: Project;
  activePaneId: string | null;
  setActivePane: (id: string) => void;
  splitPane: (paneId: string, direction: "horizontal" | "vertical") => void;
  closePane: (paneId: string) => void;
  addWindow: (type: "editor" | "terminal") => void;
  switchWindow: (windowId: string) => void;
  setWindowType: (windowId: string, type: "editor" | "terminal") => void;
  focusDirection: (direction: "h" | "j" | "k" | "l") => void;
}

const createInitialProject = (): Project => {
  const rootPaneId = uuidv4();
  const windowId = uuidv4();
  return {
    id: uuidv4(),
    name: "Unsaved Project",
    path: "",
    activeWindowId: windowId,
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
};

export const useTerminalStore = create<TerminalState>((set) => ({
  project: createInitialProject(),
  activePaneId: null,

  setActivePane: (id) => set({ activePaneId: id }),

  splitPane: (paneId, direction) => {
    set((state) => {
      const newProject = JSON.parse(JSON.stringify(state.project)) as Project;
      const windowIndex = newProject.windows.findIndex(
        (w) => w.id === newProject.activeWindowId,
      );
      if (windowIndex === -1) return state;

      const window = newProject.windows[windowIndex];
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

      return {
        project: newProject,
        activePaneId: newPaneId ? newPaneId : state.activePaneId,
      };
    });
  },

  closePane: (paneId) => {
    invoke("close_pty", { paneId });
    set((state) => {
      const newProject = JSON.parse(JSON.stringify(state.project)) as Project;
      const windowIndex = newProject.windows.findIndex(
        (w) => w.id === newProject.activeWindowId,
      );
      if (windowIndex === -1) return state;

      const window = newProject.windows[windowIndex];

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
        const freshPaneId = uuidv4();
        window.rootPane = { id: freshPaneId, type: "terminal" };
      } else {
        window.rootPane = newRoot;
      }

      return { project: newProject };
    });
  },

  addWindow: (type) => {
    set((state) => {
      const newProject = JSON.parse(JSON.stringify(state.project)) as Project;
      const windowId = uuidv4();
      const rootPaneId = uuidv4();
      newProject.windows.push({
        id: windowId,
        name: `Window ${newProject.windows.length + 1}`,
        type,
        rootPane: { id: rootPaneId, type: "terminal" },
      });
      newProject.activeWindowId = windowId;
      return { project: newProject, activePaneId: rootPaneId };
    });
  },

  switchWindow: (windowId) => {
    set((state) => {
      const newProject = JSON.parse(JSON.stringify(state.project)) as Project;
      newProject.activeWindowId = windowId;
      const window = newProject.windows.find((w) => w.id === windowId);
      let firstPaneId: string | null = null;
      const findFirst = (node: PaneNode) => {
        if (node.type === "terminal") {
          firstPaneId = node.id;
          return;
        }
        if (node.children.length > 0) findFirst(node.children[0]);
      };
      if (window) findFirst(window.rootPane);
      return { project: newProject, activePaneId: firstPaneId };
    });
  },

  setWindowType: (windowId, type) => {
    set((state) => {
      const newProject = JSON.parse(JSON.stringify(state.project)) as Project;
      const window = newProject.windows.find((w) => w.id === windowId);
      if (window) window.type = type;
      return { project: newProject };
    });
  },

  focusDirection: (direction) => {
    set((state) => {
      const window = state.project.windows.find(
        (w) => w.id === state.project.activeWindowId,
      );
      if (!window || !state.activePaneId) return state;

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

      const activeRect = rects.find((r) => r.id === state.activePaneId);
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
          // Manhattan distance between centers
          const dist =
            Math.abs(targetCenterX - activeCenterX) +
            Math.abs(targetCenterY - activeCenterY);

          // Apply a "bias" to favor candidates that are more aligned on the secondary axis
          const secondaryDist =
            direction === "h" || direction === "l"
              ? Math.abs(targetCenterY - activeCenterY)
              : Math.abs(targetCenterX - activeCenterX);

          const totalScore = dist + secondaryDist * 2; // Penalty for misalignment

          if (totalScore < minDistance) {
            minDistance = totalScore;
            bestCandidateId = r.id;
          }
        }
      });

      if (bestCandidateId) {
        return { activePaneId: bestCandidateId };
      }

      return state;
    });
  },
}));
