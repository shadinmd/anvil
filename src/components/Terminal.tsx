import { FC, useEffect, useRef } from "react";
import { Terminal as XTerminal, IDisposable } from "xterm";
import { FitAddon } from "@xterm/addon-fit";
import { ClipboardAddon } from "@xterm/addon-clipboard";
import { invoke } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import "xterm/css/xterm.css";
import { cn } from "../lib/utils";
import { useTerminalStore } from "../store";

interface TerminalProps {
  paneId: string;
  className?: string;
}

interface CachedTerminal {
  term: XTerminal;
  fitAddon: FitAddon;
  unlisteners: (UnlistenFn | IDisposable)[];
}

const terminalCache = new Map<string, CachedTerminal>();

const Terminal: FC<TerminalProps> = ({ paneId, className }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<HTMLDivElement | null>(null);
  const setActivePane = useTerminalStore((state) => state.setActivePane);
  
  const activePaneId = useTerminalStore((state) => {
    const activeProject = state.projects.find((p) => p.id === state.activeProjectId);
    return activeProject?.activePaneId;
  });

  const isCommandMode = useTerminalStore((state) => state.isCommandMode);
  const fuzzyPickerConfig = useTerminalStore(
    (state) => state.fuzzyPickerConfig,
  );
  const isNewProjectModalOpen = useTerminalStore(
    (state) => state.isNewProjectModalOpen,
  );
  
  const projectPath = useTerminalStore((state) => {
    const activeProject = state.projects.find(
      (p) => p.id === state.activeProjectId,
    );
    return activeProject?.path;
  });

  const isVimPane = useTerminalStore((state) => {
    const activeProject = state.projects.find(
      (p) => p.id === state.activeProjectId,
    );
    const activeWindow = activeProject?.windows.find(
      (w) => w.id === activeProject.activeWindowId,
    );
    return activeWindow?.type === "vim" && activeWindow.rootPane.id === paneId;
  });

  const windowType = useTerminalStore((state) => {
    const activeProject = state.projects.find(
      (p) => p.id === state.activeProjectId,
    );
    const activeWindow = activeProject?.windows.find(
      (w) => w.id === activeProject.activeWindowId,
    );
    return activeWindow?.type || "terminal";
  });

  useEffect(() => {
    if (!terminalRef.current) return;

    let cached: CachedTerminal;
    let isNew = false;

    if (terminalCache.has(paneId)) {
      cached = terminalCache.get(paneId)!;
    } else {
      isNew = true;
      const term = new XTerminal({
        allowProposedApi: true,
        allowTransparency: true,
        cursorBlink: false,
        cursorStyle: "block",
        fontFamily: "Hack Nerd Font Mono, monospace",
        fontSize: 12,
        fontWeight: "600",
        macOptionIsMeta: true,
        theme: {
          background: "rgba(0,0,0,0)",
          foreground: "#ffffff",
          cursor: "#ffffff",
          selectionBackground: "#334155",
          black: "#18181b",
          red: "#ef4444",
          green: "#22c55e",
          yellow: "#eab308",
          blue: "#3b82f6",
          magenta: "#a855f7",
          cyan: "#06b6d4",
          white: "#ffffff",
          brightBlack: "#475569",
          brightRed: "#f87171",
          brightGreen: "#4ade80",
          brightYellow: "#facc15",
          brightBlue: "#60a5fa",
          brightMagenta: "#c084fc",
          brightCyan: "#22d3ee",
          brightWhite: "#ffffff",
        },
      });

      const fitAddon = new FitAddon();
      const clipboardAddon = new ClipboardAddon();
      term.loadAddon(fitAddon);
      term.loadAddon(clipboardAddon);

      cached = { term, fitAddon, unlisteners: [] };
      terminalCache.set(paneId, cached);

      // Persistent listeners
      cached.unlisteners.push(
        term.onData((data) => {
          invoke("write_to_pty", { paneId, data });
        }),
      );

      cached.unlisteners.push(
        term.onResize(({ rows, cols }) => {
          invoke("resize_pty", { paneId, rows, cols });
        }),
      );

      listen<string>(`terminal:data:${paneId}`, (event) => {
        term.write(event.payload);
      }).then((unlisten) => cached.unlisteners.push({ dispose: unlisten }));

      listen<void>(`terminal:exit:${paneId}`, () => {
        useTerminalStore.getState().closePane(paneId);
        const c = terminalCache.get(paneId);
        if (c) {
          c.unlisteners.forEach((u) =>
            typeof u === "function" ? u() : u.dispose(),
          );
          c.term.dispose();
          terminalCache.delete(paneId);
        }
      }).then((unlisten) => cached.unlisteners.push({ dispose: unlisten }));
    }

    const { term, fitAddon } = cached;

    // Attach to current DOM element
    terminalRef.current.innerHTML = "";
    term.open(terminalRef.current);

    const customKeyHandler = (event: KeyboardEvent) => {
      if (event.type !== "keydown") return true;
      const { key, metaKey, altKey, code } = event;

      if (metaKey) {
        if (key === "c") {
          const selection = term.getSelection();
          if (selection) {
            navigator.clipboard.writeText(selection);
            return false;
          }
        }
        if (key === "v") {
          navigator.clipboard.readText().then((text) => {
            if (text) invoke("write_to_pty", { paneId, data: text });
          });
          return false;
        }
        if (key >= "1" && key <= "9") {
          invoke("write_to_pty", { paneId, data: `\x1b${key}` });
          return false;
        }
        if (["h", "j", "k", "l", "i"].includes(key.toLowerCase())) {
          if (windowType === "vim") {
            invoke("write_to_pty", {
              paneId,
              data: `\x1b${key.toLowerCase()}`,
            });
          } else if (key.toLowerCase() !== "i") {
            useTerminalStore
              .getState()
              .focusDirection(key.toLowerCase() as any);
          }
          return false;
        }
      }

      if (altKey) {
        let char = "";
        if (code.startsWith("Key")) char = code.slice(3).toLowerCase();
        else if (code.startsWith("Digit")) char = code.slice(5);
        if (char) {
          invoke("write_to_pty", { paneId, data: `\x1b${char}` });
          return false;
        }
      }
      return true;
    };

    const keyHandlerDisposable =
      term.attachCustomKeyEventHandler(customKeyHandler);

    const resizeObserver = new ResizeObserver(() => {
      requestAnimationFrame(() => {
        try {
          fitAddon.fit();
        } catch (e) {}
      });
    });

    if (containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }

    const getActivePaneId = () => {
      const s = useTerminalStore.getState();
      const p = s.projects.find((proj) => proj.id === s.activeProjectId);
      return p?.activePaneId;
    };

    requestAnimationFrame(() => {
      fitAddon.fit();
      if (getActivePaneId() === paneId) {
        term.focus();
      }
      if (isNew) {
        setTimeout(() => {
          invoke("start_shell", {
            paneId,
            rows: term.rows,
            cols: term.cols,
            cwd: projectPath,
            command: isVimPane ? "vi" : undefined,
          });
        }, 50);
      }
    });

    const attemptFocus = () => {
      const state = useTerminalStore.getState();
      if (
        getActivePaneId() === paneId &&
        !state.isCommandMode &&
        !state.fuzzyPickerConfig &&
        !state.isNewProjectModalOpen
      ) {
        requestAnimationFrame(() => {
          term.focus();
          setTimeout(() => {
            if (getActivePaneId() === paneId) {
              term.focus();
            }
          }, 100);
        });
      }
    };

    window.addEventListener("focus", attemptFocus);

    return () => {
      window.removeEventListener("focus", attemptFocus);
      resizeObserver.disconnect();
      if (
        keyHandlerDisposable &&
        typeof keyHandlerDisposable.dispose === "function"
      ) {
        keyHandlerDisposable.dispose();
      }
      if (terminalRef.current) {
        terminalRef.current.innerHTML = "";
      }
    };
  }, [paneId, windowType]);

  useEffect(() => {
    if (
      activePaneId === paneId &&
      !isCommandMode &&
      !fuzzyPickerConfig &&
      !isNewProjectModalOpen
    ) {
      const cached = terminalCache.get(paneId);
      if (cached) {
        requestAnimationFrame(() => {
          cached.term.focus();
          setTimeout(() => {
            const currentState = useTerminalStore.getState();
            const currentProject = currentState.projects.find(p => p.id === currentState.activeProjectId);
            if (
              currentProject?.activePaneId === paneId &&
              !currentState.isCommandMode &&
              !currentState.fuzzyPickerConfig &&
              !currentState.isNewProjectModalOpen
            ) {
              cached.term.focus();
            }
          }, 100);
        });
      }
    }
  }, [
    activePaneId,
    paneId,
    isCommandMode,
    fuzzyPickerConfig,
    isNewProjectModalOpen,
  ]);

  return (
    <div
      className={cn(
        "w-full h-full p-1",
        className,
      )}
    >
      <div
        ref={containerRef}
        className={cn(
          "w-full h-full overflow-hidden pt-2 px-2 flex flex-col",
          "bg-zinc-900/80 backdrop-blur-sm rounded-lg border border-white/5 shadow-2xl transition-all duration-200",
          activePaneId === paneId
            ? "ring-1 ring-blue-400/30 border-blue-400/20"
            : "",
        )}
        onMouseDown={() => setActivePane(paneId)}
      >
        <div ref={terminalRef} className="flex-1 min-h-0 w-full" />
      </div>
    </div>
  );
};

export default Terminal;
