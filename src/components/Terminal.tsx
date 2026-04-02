import { FC, useEffect, useRef } from "react";
import { Terminal as XTerminal } from "xterm";
import { FitAddon } from "@xterm/addon-fit";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "xterm/css/xterm.css";
import { cn } from "../lib/utils";

interface TerminalProps {
  className?: string;
}

const Terminal: FC<TerminalProps> = ({ className }) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!ref.current) return;

    const term = new XTerminal({
      allowProposedApi: true,
      cursorBlink: false,
      cursorStyle: "block",
      fontFamily: "Hack Nerd Font Mono, monospace",
      fontSize: 12,
      fontWeight: "600",
      macOptionIsMeta: true,
      theme: {
        background: "#000000",
        foreground: "#ffffff",
        cursor: "#ffffff",
        selectionBackground: "#334155",
        black: "#000000",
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
    term.loadAddon(fitAddon);

    term.open(ref.current);
    fitAddon.fit();
    term.focus();

    term.attachCustomKeyEventHandler((event) => {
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
            if (text) {
              invoke("write_to_pty", { data: text });
            }
          });
          return false;
        }
        if (
          (key >= "1" && key <= "9") ||
          ["h", "j", "k", "l", "i"].includes(key)
        ) {
          invoke("write_to_pty", { data: `\x1b${key}` });
          return false;
        }
      }

      if (altKey) {
        let char = "";
        if (code.startsWith("Key")) {
          char = code.slice(3).toLowerCase();
        } else if (code.startsWith("Digit")) {
          char = code.slice(5);
        }

        if (char) {
          invoke("write_to_pty", { data: `\x1b${char}` });
          return false;
        }
      }

      return true;
    });

    invoke("start_shell", { rows: term.rows, cols: term.cols });

    term.onResize(({ rows, cols }) => {
      invoke("resize_pty", { rows, cols });
    });

    const unlistenPromise = listen<string>("terminal:data", (event) => {
      term.write(event.payload);
    });

    term.onData((data) => {
      invoke("write_to_pty", { data });
    });

    const handleResize = () => {
      fitAddon.fit();
    };

    const handleFocus = () => {
      term.focus();
    };

    window.addEventListener("resize", handleResize);
    window.addEventListener("focus", handleFocus);

    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("focus", handleFocus);
      unlistenPromise.then((u) => u());
      term.dispose();
    };
  }, []);

  return (
    <div
      ref={ref}
      className={cn("w-full h-full overflow-hidden p-2.5", className)}
    />
  );
};

export default Terminal;
