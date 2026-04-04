import { useRef, useEffect, useCallback } from "react";
import {
  Panel,
  Group as PanelGroup,
  Separator as PanelResizeHandle,
} from "react-resizable-panels";
import MonacoEditor from "@monaco-editor/react";
import { initVimMode, VimMode } from "monaco-vim";
import * as fuzzysort from "fuzzysort";
import { cn } from "../lib/utils";
import { useTerminalStore } from "../store";
import { invoke } from "@tauri-apps/api/core";
import FileExplorer from "./FileExplorer";
import LspStats from "./LspStats";
import { lspRegistry, startLanguageClient } from "../lib/lsp";
import { createSemanticTokensProvider } from "../lib/tree-sitter";

const Editor = ({ paneId }: { paneId: string }) => {
  const vimModeRef = useRef<any>(null);
  const editorRef = useRef<any>(null);
  const statusNodeRef = useRef<HTMLDivElement>(null);
  const currentModeRef = useRef("NORMAL");

  const activePaneId = useTerminalStore((state) => {
    const activeProject = state.projects.find(
      (p) => p.id === state.activeProjectId,
    );
    return activeProject?.activePaneId;
  });

  const editorState = useTerminalStore((state) => {
    const activeProject = state.projects.find(
      (p) => p.id === state.activeProjectId,
    );
    return activeProject?.editorStates[paneId];
  });

  const updateEditorState = useTerminalStore(
    (state) => state.updateEditorState,
  );
  const filePath = editorState?.filePath || null;
  const showExplorer = editorState?.showExplorer ?? true;
  const showLspStats = editorState?.showLspStats ?? false;

  const isCommandMode = useTerminalStore((state) => state.isCommandMode);
  const fuzzyPickerConfig = useTerminalStore(
    (state) => state.fuzzyPickerConfig,
  );
  const isNewProjectModalOpen = useTerminalStore(
    (state) => state.isNewProjectModalOpen,
  );
  const setFuzzyPickerConfig = useTerminalStore(
    (state) => state.setFuzzyPickerConfig,
  );

  const projectPath = useTerminalStore((state) => {
    const activeProject = state.projects.find(
      (p) => p.id === state.activeProjectId,
    );
    return activeProject?.path || "";
  });

  const getLanguage = (path: string) => {
    const extension = path.split(".").pop() || "";
    const languageMap: Record<string, string> = {
      ts: "typescript",
      tsx: "typescript",
      js: "javascript",
      jsx: "javascript",
      rs: "rust",
      toml: "toml",
      json: "json",
      md: "markdown",
      css: "css",
      html: "html",
    };
    return languageMap[extension] || "plaintext";
  };

  const handleFileSelect = useCallback(
    async (path: string) => {
      const monaco = (window as any).monaco;
      if (!monaco) {
        // If monaco isn't ready yet, just update the state.
        // The onMount handler will pick it up.
        updateEditorState(paneId, { filePath: path });
        return;
      }

      const uri = monaco.Uri.parse(`file://${path}`);
      let model = monaco.editor.getModel(uri);

      if (!model) {
        try {
          const data: string = await invoke("read_file_content", { path });
          model = monaco.editor.createModel(data, getLanguage(path), uri);
        } catch (e) {
          console.error("Failed to read file:", e);
        }
      }

      if (editorRef.current && model) {
        editorRef.current.setModel(model);
      }

      updateEditorState(paneId, { filePath: path });
    },
    [paneId, updateEditorState, editorRef],
  );

  const saveFile = useCallback(async () => {
    if (!filePath || !editorRef.current) return;

    try {
      const model = editorRef.current.getModel();
      if (!model) return;

      const fileContent = model.getValue();
      await invoke("write_file_content", {
        path: filePath,
        content: fileContent,
      });
      console.log("File saved successfully:", filePath);
    } catch (e) {
      console.error("Failed to save file:", e);
    }
  }, [filePath, editorRef]);

  // Stable reference for the save function to avoid stale closures in Vim :w
  const saveFileRef = useRef(saveFile);
  useEffect(() => {
    saveFileRef.current = saveFile;
  }, [saveFile]);

  // Track save functions globally to handle Vim Ex commands which are global
  useEffect(() => {
    (window as any).anvilSaveFunctions =
      (window as any).anvilSaveFunctions || new Map();
    (window as any).anvilSaveFunctions.set(paneId, saveFile);
    return () => {
      (window as any).anvilSaveFunctions.delete(paneId);
    };
  }, [paneId, saveFile]);

  // Define global Vim commands once
  useEffect(() => {
    const V = (VimMode as any).Vim;
    if (V && V.defineEx && !(window as any).anvilVimCommandsRegistered) {
      V.defineEx("w", "w", () => {
        const state = useTerminalStore.getState();
        const activeProjectId = state.activeProjectId;
        const project = state.projects.find((p) => p.id === activeProjectId);
        const activePaneId = project?.activePaneId;

        if (activePaneId) {
          const saveFn = (window as any).anvilSaveFunctions?.get(activePaneId);
          if (saveFn) saveFn();
        }
      });
      (window as any).anvilVimCommandsRegistered = true;
    }
  }, []);

  const openFileSearch = useCallback(async () => {
    const currentProjectId = useTerminalStore.getState().activeProjectId;
    const currentProject = useTerminalStore
      .getState()
      .projects.find((p) => p.id === currentProjectId);

    if (!currentProject) return;

    try {
      const files: any[] = await invoke("list_files_flat", {
        path: currentProject.path,
      });

      setFuzzyPickerConfig({
        placeholder: "Search files...",
        items: files,
        searchKeys: ["relative_path"],
        onSelect: (file) => {
          handleFileSelect(file.path);
        },
        renderItem: (item, isSelected, result) => (
          <div className="flex items-center justify-between w-full">
            <div className="flex flex-col overflow-hidden">
              <span
                className={cn(
                  "truncate",
                  isSelected ? "text-blue-400" : "text-zinc-300",
                )}
              >
                {item.name}
              </span>
              <span className="text-[10px] opacity-50 truncate font-mono">
                {result
                  ? (() => {
                      const highlightFn =
                        (fuzzysort as any).highlight ||
                        (fuzzysort as any).default?.highlight;
                      if (!highlightFn) return item.relative_path;
                      return (
                        <div
                          dangerouslySetInnerHTML={{
                            __html:
                              highlightFn(
                                result[0],
                                '<span class="text-blue-400 font-black">',
                                "</span>",
                              ) || item.relative_path,
                          }}
                        />
                      );
                    })()
                  : item.relative_path}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0 ml-4">
              <span className="text-[9px] opacity-20 uppercase font-bold tracking-tighter">
                {item.name.split(".").pop()}
              </span>
            </div>
          </div>
        ),
      });
    } catch (e) {
      console.error("Failed to list files:", e);
    }
  }, [handleFileSelect, setFuzzyPickerConfig]);

  const sequenceRef = useRef<{ lastKey: string; lastTime: number }>({
    lastKey: "",
    lastTime: 0,
  });

  const getActivePaneId = () => {
    const s = useTerminalStore.getState();
    const p = s.projects.find((proj) => proj.id === s.activeProjectId);
    return p?.activePaneId;
  };

  // Handle Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (getActivePaneId() !== paneId) return;

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;

      const now = Date.now();
      const seq = sequenceRef.current;
      const isSequenceValid = now - seq.lastTime < 1000;

      if (e.key === " ") {
        seq.lastKey = " ";
        seq.lastTime = now;
        e.preventDefault();
      } else if (seq.lastKey === " " && e.key === "e" && isSequenceValid) {
        seq.lastKey = "";
        seq.lastTime = 0;
        e.preventDefault();
        const currentStore = useTerminalStore.getState();
        const currentProject = currentStore.projects.find(
          (p) => p.id === currentStore.activeProjectId,
        );
        const currentShowExplorer =
          currentProject?.editorStates[paneId]?.showExplorer ?? true;
        updateEditorState(paneId, { showExplorer: !currentShowExplorer });
      } else if (seq.lastKey === " " && e.key === "i" && isSequenceValid) {
        seq.lastKey = "";
        seq.lastTime = 0;
        e.preventDefault();
        const currentStore = useTerminalStore.getState();
        const currentProject = currentStore.projects.find(
          (p) => p.id === currentStore.activeProjectId,
        );
        const currentShowLspStats =
          currentProject?.editorStates[paneId]?.showLspStats ?? false;
        updateEditorState(paneId, { showLspStats: !currentShowLspStats });
      } else if (seq.lastKey === " " && e.key === "s" && isSequenceValid) {
        seq.lastKey = "s";
        seq.lastTime = now;
        e.preventDefault();
      } else if (seq.lastKey === "s" && e.key === "f" && isSequenceValid) {
        seq.lastKey = "";
        seq.lastTime = 0;
        e.preventDefault();
        openFileSearch();
      } else if (!["Shift", "Control", "Alt", "Meta"].includes(e.key)) {
        seq.lastKey = "";
        seq.lastTime = 0;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    activePaneId,
    paneId,
    filePath,
    openFileSearch,
    showExplorer,
    showLspStats,
    updateEditorState,
  ]);

  // LSP activation
  useEffect(() => {
    const checkLSP = async () => {
      if (!filePath) return;
      const extension = filePath.split(".").pop()?.toLowerCase();
      const config = lspRegistry.find((c) =>
        c.languages.some(
          (l) =>
            l === extension ||
            (l === "typescript" &&
              (extension === "ts" || extension === "tsx")) ||
            (l === "javascript" && (extension === "js" || extension === "jsx")),
        ),
      );

      if (config && projectPath) {
        await startLanguageClient(config, projectPath);
      }
    };

    checkLSP();
  }, [filePath, projectPath]);

  // Mode tracking
  useEffect(() => {
    if (!statusNodeRef.current) return;

    const observer = new MutationObserver(() => {
      const text = statusNodeRef.current?.textContent || "";
      if (text.includes("--")) {
        const mode = text.replace(/--\s*(.*?)\s*--/g, "$1").trim();
        const normalizedMode = mode || "NORMAL";
        currentModeRef.current = normalizedMode;
      }
    });

    observer.observe(statusNodeRef.current, {
      childList: true,
      characterData: true,
      subtree: true,
    });

    return () => observer.disconnect();
  }, []);

  // Focus tracking
  useEffect(() => {
    if (
      activePaneId === paneId &&
      !isCommandMode &&
      !fuzzyPickerConfig &&
      !isNewProjectModalOpen &&
      editorRef.current
    ) {
      requestAnimationFrame(() => {
        editorRef.current.focus();
        setTimeout(() => {
          if (getActivePaneId() === paneId) {
            editorRef.current.focus();
          }
        }, 100);
      });
    }
  }, [
    activePaneId,
    paneId,
    isCommandMode,
    fuzzyPickerConfig,
    isNewProjectModalOpen,
  ]);

  useEffect(() => {
    return () => {
      if (vimModeRef.current) {
        vimModeRef.current.dispose();
      }
    };
  }, []);

  return (
    <div className="w-full h-full p-1 overflow-hidden">
      <PanelGroup orientation="horizontal">
        {showExplorer && (
          <>
            <Panel defaultSize={"15rem"} minSize={10} order={1}>
              <div className="h-full pr-1">
                <FileExplorer
                  projectPath={projectPath}
                  onFileSelect={handleFileSelect}
                />
              </div>
            </Panel>
            <PanelResizeHandle className="w-px bg-white/5 hover:bg-blue-500/50 transition-colors duration-200" />
          </>
        )}

        <Panel minSize={30} order={2}>
          <div
            className={cn(
              "flex-1 h-full min-h-0 overflow-hidden relative flex flex-col mx-1",
              "bg-zinc-900/80 backdrop-blur-sm rounded-lg border border-white/5 shadow-2xl transition-all duration-200",
              activePaneId === paneId
                ? "ring-1 ring-blue-400/30 border-blue-400/20"
                : "",
            )}
            onMouseDown={() =>
              useTerminalStore.getState().setActivePane(paneId)
            }
          >
            {filePath && (
              <div className="h-7 px-4 flex items-center border-b border-white/5 bg-black/20 shrink-0">
                <span className="text-[10px] font-mono text-zinc-500 truncate">
                  {filePath.replace(projectPath, "")}
                </span>
              </div>
            )}

            <div className="flex-1 min-h-0 w-full relative">
              {filePath ? (
                <MonacoEditor
                  height="100%"
                  options={{
                    minimap: { enabled: false },
                    fontSize: 12,
                    fontFamily: "Hack Nerd Font Mono",
                    fontWeight: "600",
                    automaticLayout: true,
                    scrollBeyondLastLine: false,
                    renderLineHighlight: "all",
                    scrollbar: { vertical: "hidden", horizontal: "hidden" },
                    formatOnType: true,
                    lineNumbers: "relative",
                    overviewRulerBorder: false,
                    "semanticHighlighting.enabled": true,
                    stickyScroll: { enabled: false },
                    overviewRulerLanes: 0,
                    smoothScrolling: true,
                    cursorSmoothCaretAnimation: "on",
                    cursorBlinking: "smooth",
                  }}
                  beforeMount={(monaco) => {
                    (window as any).monaco = monaco;
                    monaco.editor.defineTheme("anvil-theme", {
                      base: "vs-dark",
                      inherit: true,
                      rules: [],
                      colors: { "editor.background": "#00000000" },
                    });

                    // Register Tree-sitter semantic tokens providers
                    const languages = [
                      "rust",
                      "typescript",
                      "javascript",
                      "tsx",
                      "jsx",
                      "toml",
                    ];
                    languages.forEach((lang) => {
                      if (
                        !(window as any)[
                          `anvilSemanticTokensRegistered_${lang}`
                        ]
                      ) {
                        monaco.languages.registerDocumentSemanticTokensProvider(
                          lang,
                          createSemanticTokensProvider(lang) as any,
                        );
                        (window as any)[
                          `anvilSemanticTokensRegistered_${lang}`
                        ] = true;
                      }
                    });
                  }}
                  onMount={async (editor, monaco) => {
                    editorRef.current = editor;

                    editor.onKeyDown((e) => {
                      if (e.keyCode === 9 /* Escape */) {
                        e.browserEvent.preventDefault();
                      }
                    });

                    editor.addCommand(
                      monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS,
                      () => {
                        const saveFn = (window as any).anvilSaveFunctions?.get(
                          paneId,
                        );
                        if (saveFn) saveFn();
                      },
                    );

                    // Robust shortcut handling directly inside Monaco
                    editor.onKeyDown((e) => {
                      if (e.ctrlKey || e.metaKey || e.altKey) return;
                      if (currentModeRef.current !== "NORMAL") return;
                      const now = Date.now();
                      const seq = sequenceRef.current;
                      const isSequenceValid = now - seq.lastTime < 1000;

                      if (e.browserEvent.key === " ") {
                        seq.lastKey = " ";
                        seq.lastTime = now;
                        e.stopPropagation();
                        e.browserEvent.preventDefault();
                      } else if (
                        seq.lastKey === " " &&
                        e.browserEvent.key === "e" &&
                        isSequenceValid
                      ) {
                        seq.lastKey = "";
                        seq.lastTime = 0;
                        e.stopPropagation();
                        e.browserEvent.preventDefault();

                        const currentStore = useTerminalStore.getState();
                        const currentProject = currentStore.projects.find(
                          (p) => p.id === currentStore.activeProjectId,
                        );
                        const currentShowExplorer =
                          currentProject?.editorStates[paneId]?.showExplorer ??
                          true;
                        updateEditorState(paneId, {
                          showExplorer: !currentShowExplorer,
                        });
                      } else if (
                        seq.lastKey === " " &&
                        e.browserEvent.key === "i" &&
                        isSequenceValid
                      ) {
                        seq.lastKey = "";
                        seq.lastTime = 0;
                        e.stopPropagation();
                        e.browserEvent.preventDefault();

                        const currentStore = useTerminalStore.getState();
                        const currentProject = currentStore.projects.find(
                          (p) => p.id === currentStore.activeProjectId,
                        );
                        const currentShowLspStats =
                          currentProject?.editorStates[paneId]?.showLspStats ??
                          false;
                        updateEditorState(paneId, {
                          showLspStats: !currentShowLspStats,
                        });
                      } else if (
                        seq.lastKey === " " &&
                        e.browserEvent.key === "s" &&
                        isSequenceValid
                      ) {
                        seq.lastKey = "s";
                        seq.lastTime = now;
                        e.stopPropagation();
                        e.browserEvent.preventDefault();
                      } else if (
                        seq.lastKey === "s" &&
                        e.browserEvent.key === "f" &&
                        isSequenceValid
                      ) {
                        seq.lastKey = "";
                        seq.lastTime = 0;
                        e.stopPropagation();
                        e.browserEvent.preventDefault();
                        openFileSearch();
                      } else if (
                        !["Shift", "Control", "Alt", "Meta"].includes(
                          e.browserEvent.key,
                        )
                      ) {
                        seq.lastKey = "";
                        seq.lastTime = 0;
                      }
                    });

                    // Ensure the persistent model is loaded on mount
                    if (filePath) {
                      const uri = monaco.Uri.parse(`file://${filePath}`);
                      let model = monaco.editor.getModel(uri);
                      if (!model) {
                        try {
                          const data: string = await invoke(
                            "read_file_content",
                            {
                              path: filePath,
                            },
                          );
                          model = monaco.editor.createModel(
                            data,
                            getLanguage(filePath),
                            uri,
                          );
                        } catch (e) {
                          console.error(
                            "Failed to load initial file content:",
                            e,
                          );
                        }
                      }
                      if (model) {
                        editor.setModel(model);
                      }
                    }

                    if (!statusNodeRef.current) {
                      const statusNode = document.createElement("div");
                      statusNode.style.position = "absolute";
                      statusNode.style.bottom = "8px";
                      statusNode.style.right = "12px";
                      statusNode.style.zIndex = "10";
                      statusNode.style.fontSize = "11px";
                      statusNode.style.fontFamily = "monospace";
                      statusNode.style.color = "#60a5fa";
                      statusNode.style.background = "rgba(0,0,0,0.6)";
                      statusNode.style.padding = "2px 8px";
                      statusNode.style.borderRadius = "4px";
                      statusNode.style.pointerEvents = "none";
                      statusNode.style.userSelect = "none";
                      statusNode.style.fontWeight = "bold";
                      statusNode.style.border =
                        "1px solid rgba(255,255,255,0.05)";
                      statusNodeRef.current = statusNode;
                      editor.getDomNode()?.appendChild(statusNode);
                    }

                    if (vimModeRef.current) {
                      vimModeRef.current.dispose();
                    }
                    vimModeRef.current = initVimMode(
                      editor,
                      statusNodeRef.current,
                    );

                    const V = (window as any).Vim;
                    if (V && V.defineEx) {
                      V.defineEx("w", "w", () => {
                        const saveFn = (window as any).anvilSaveFunctions?.get(
                          paneId,
                        );
                        if (saveFn) saveFn();
                      });
                    }

                    if (getActivePaneId() === paneId) {
                      editor.focus();
                    }
                  }}
                  theme="anvil-theme"
                />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-zinc-600 animate-in fade-in duration-500">
                  <div className="w-16 h-16 rounded-xl bg-white/2 border border-white/5 flex items-center justify-center text-3xl">
                    󰈔
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <span className="text-[11px] font-bold uppercase tracking-widest">
                      No File Selected
                    </span>
                    <span className="text-[10px] font-mono opacity-60">
                      Select a file from the explorer or press{" "}
                      <span className="text-blue-400/60 font-bold">
                        Space sf
                      </span>
                    </span>
                  </div>
                </div>
              )}
              <div
                ref={statusNodeRef}
                className="absolute bottom-2 right-3 z-10 text-[11px] font-mono font-bold text-blue-400 bg-black/60 px-2 py-0.5 rounded border border-white/5 pointer-events-none select-none uppercase tracking-tighter shadow-xl"
              />
            </div>
          </div>
        </Panel>

        {showLspStats && (
          <>
            <PanelResizeHandle className="w-px bg-white/5 hover:bg-blue-500/50 transition-colors duration-200" />
            <Panel defaultSize={"18rem"} minSize={15} order={3}>
              <div className="h-full pl-1">
                <LspStats />
              </div>
            </Panel>
          </>
        )}
      </PanelGroup>
    </div>
  );
};

export default Editor;
