import { Project, EditorState } from "./Project";

export interface FuzzyPickerConfig<T = any> {
  items: T[];
  searchKeys: string[];
  placeholder?: string;
  onSelect: (item: T) => void;
  renderItem?: (item: T, isSelected: boolean, highlight?: any) => React.ReactNode;
}

export interface TerminalState {
  projects: Project[];
  activeProjectId: string;
  hasInitialized: boolean;
  isCommandMode: boolean;
  setCommandMode: (isCommandMode: boolean) => void;
  fuzzyPickerConfig: FuzzyPickerConfig | null;
  setFuzzyPickerConfig: (config: FuzzyPickerConfig | null) => void;
  isNewProjectModalOpen: boolean;
  setNewProjectModalOpen: (open: boolean) => void;
  createNewProject: (name: string, path: string) => void;
  switchProject: (projectId: string) => void;
  initialize: () => Promise<void>;
  updateEditorState: (paneId: string, state: Partial<EditorState>) => void;
  setActivePane: (id: string) => void;
  splitPane: (paneId: string, direction: "horizontal" | "vertical") => void;
  closePane: (paneId: string) => void;
  addWindow: (type: "vim" | "terminal" | "editor") => void;
  switchWindow: (windowId: string) => void;
  setWindowType: (windowId: string, type: "vim" | "terminal" | "editor") => void;
  focusDirection: (direction: "h" | "j" | "k" | "l") => void;
}
