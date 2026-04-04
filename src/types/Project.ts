import { Window } from "./Window";

export interface EditorState {
  filePath: string | null;
  showExplorer: boolean;
  showLspStats: boolean;
}

export type Project = {
  id: string;
  name: string;
  path: string;
  windows: Window[];
  activeWindowId: string;
  activePaneId: string | null;
  editorStates: Record<string, EditorState>;
};
