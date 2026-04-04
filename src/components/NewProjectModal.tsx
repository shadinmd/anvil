import React, { useState, useEffect, useRef } from "react";
import Modal from "./Modal";
import { useTerminalStore } from "../store";
import { invoke } from "@tauri-apps/api/core";
import { cn } from "../lib/utils";

const NewProjectModal = () => {
  const isOpen = useTerminalStore((state) => state.isNewProjectModalOpen);
  const onClose = () =>
    useTerminalStore.getState().setNewProjectModalOpen(false);
  const createNewProject = useTerminalStore((state) => state.createNewProject);

  const [name, setName] = useState("");
  const [path, setPath] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestionIndex, setSuggestionIndex] = useState(-1);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const pathInputRef = useRef<HTMLInputElement>(null);
  const lastFocusedInput = useRef<"name" | "path">("name");

  useEffect(() => {
    if (isOpen) {
      setName("");
      setPath("~/");
      setSuggestions([]);
      setSuggestionIndex(-1);
      setShowSuggestions(false);
      lastFocusedInput.current = "name";
      setTimeout(() => nameInputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  useEffect(() => {
    const handleWindowFocus = () => {
      if (isOpen) {
        if (lastFocusedInput.current === "name") {
          nameInputRef.current?.focus();
        } else {
          pathInputRef.current?.focus();
        }
      }
    };

    window.addEventListener("focus", handleWindowFocus);
    return () => window.removeEventListener("focus", handleWindowFocus);
  }, [isOpen]);

  useEffect(() => {
    const fetchSuggestions = async () => {
      if (!path || !showSuggestions) {
        setSuggestions([]);
        return;
      }

      const lastSlashIndex = path.lastIndexOf("/");
      const dirPart =
        lastSlashIndex === -1 ? "." : path.substring(0, lastSlashIndex + 1);
      const partialName = path.substring(lastSlashIndex + 1);

      try {
        const dirs: string[] = await invoke("list_directories", {
          path: dirPart,
        });
        const filtered = dirs.filter((d) =>
          d.toLowerCase().startsWith(partialName.toLowerCase()),
        );
        setSuggestions(filtered);
        if (filtered.length > 0) {
          setSuggestionIndex(0);
        } else {
          setSuggestionIndex(-1);
        }
      } catch (e) {
        setSuggestions([]);
        setSuggestionIndex(-1);
      }
    };

    const timer = setTimeout(fetchSuggestions, 100);
    return () => clearTimeout(timer);
  }, [path, showSuggestions]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      if (suggestions.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        setSuggestions([]);
        setShowSuggestions(false);
      }
      return;
    }

    if (e.key === "Tab") {
      e.preventDefault();
      if (suggestions.length > 0 && suggestionIndex !== -1) {
        const lastSlashIndex = path.lastIndexOf("/");
        const dirPart =
          lastSlashIndex === -1 ? "" : path.substring(0, lastSlashIndex + 1);
        setPath(dirPart + suggestions[suggestionIndex] + "/");
        setShowSuggestions(true);
      }
    } else if (e.key === "n" && e.ctrlKey) {
      e.preventDefault();
      if (suggestions.length > 0) {
        setShowSuggestions(true);
        setSuggestionIndex((prev) => (prev + 1) % suggestions.length);
      }
    } else if (e.key === "p" && e.ctrlKey) {
      e.preventDefault();
      if (suggestions.length > 0) {
        setShowSuggestions(true);
        setSuggestionIndex(
          (prev) => (prev - 1 + suggestions.length) % suggestions.length,
        );
      }
    } else if (
      e.key === "Enter" &&
      suggestionIndex !== -1 &&
      suggestions.length > 0
    ) {
      e.preventDefault();
      const lastSlashIndex = path.lastIndexOf("/");
      const dirPart =
        lastSlashIndex === -1 ? "" : path.substring(0, lastSlashIndex + 1);
      setPath(dirPart + suggestions[suggestionIndex] + "/");
      setShowSuggestions(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim() && path.trim()) {
      createNewProject(name.trim(), path.trim());
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-md overflow-visible"
    >
      <div className="flex items-center gap-3 px-4 py-3 border-b border-white/5 bg-white/5">
        <span className="text-blue-400 font-bold shrink-0"></span>
        <span className="text-zinc-200 font-mono text-sm font-bold uppercase tracking-wider">
          New Project
        </span>
      </div>

      <form onSubmit={handleSubmit} className="p-6 space-y-4">
        <div className="space-y-1.5">
          <label className="text-[10px] text-zinc-500 font-mono uppercase tracking-widest block ml-1">
            Project Name
          </label>
          <input
            ref={nameInputRef}
            type="text"
            className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-zinc-200 font-mono text-sm focus:border-blue-400/50 focus:ring-1 focus:ring-blue-400/50 outline-none transition-all placeholder:text-zinc-700"
            placeholder="e.g. My Awesome Project"
            value={name}
            onFocus={() => (lastFocusedInput.current = "name")}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="space-y-1.5 relative">
          <label className="text-[10px] text-zinc-500 font-mono uppercase tracking-widest block ml-1">
            Directory Path
          </label>
          <input
            ref={pathInputRef}
            type="text"
            className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-zinc-200 font-mono text-sm focus:border-blue-400/50 focus:ring-1 focus:ring-blue-400/50 outline-none transition-all placeholder:text-zinc-700"
            placeholder="e.g. ~/code/awesome-project"
            value={path}
            onFocus={() => {
              lastFocusedInput.current = "path";
              setShowSuggestions(true);
            }}
            onKeyDown={handleKeyDown}
            onChange={(e) => {
              setPath(e.target.value);
              setShowSuggestions(true);
              setSuggestionIndex(-1);
            }}
          />
          {suggestions.length > 0 && showSuggestions && (
            <div className="absolute left-0 right-0 top-full mt-1 bg-zinc-900/95 backdrop-blur-md border border-white/10 rounded-lg shadow-2xl z-50 max-h-40 overflow-y-auto no-scrollbar py-1">
              {suggestions.map((s, i) => (
                <div
                  key={s}
                  className={cn(
                    "px-3 py-1.5 text-xs font-mono transition-colors cursor-pointer",
                    i === suggestionIndex
                      ? "bg-blue-400/10 text-blue-400"
                      : "text-zinc-400 hover:bg-white/5",
                  )}
                  onClick={() => {
                    const lastSlashIndex = path.lastIndexOf("/");
                    const dirPart =
                      lastSlashIndex === -1
                        ? ""
                        : path.substring(0, lastSlashIndex + 1);
                    setPath(dirPart + s + "/");
                    setShowSuggestions(true);
                    pathInputRef.current?.focus();
                  }}
                >
                  {s}/
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="pt-2 flex items-center gap-3">
          <button
            type="submit"
            disabled={!name.trim() || !path.trim()}
            className="flex-1 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 text-blue-400 font-mono text-xs font-bold py-2 rounded-lg transition-all disabled:opacity-30 disabled:hover:bg-blue-500/10"
          >
            CREATE PROJECT
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 bg-white/5 hover:bg-white/10 border border-white/5 text-zinc-400 font-mono text-xs font-bold py-2 rounded-lg transition-all"
          >
            CANCEL
          </button>
        </div>
      </form>

      <div className="px-4 py-2 border-t border-white/5 flex items-center justify-between text-[10px] text-zinc-600 font-mono uppercase tracking-widest bg-black/20 shrink-0">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1">
            <span className="text-zinc-400">↵</span> Create
          </span>
          <span className="flex items-center gap-1">
            <span className="text-zinc-400">Tab</span> Complete
          </span>
        </div>
        <span className="flex items-center gap-1">
          Esc <span className="text-zinc-400">Cancel</span>
        </span>
      </div>
    </Modal>
  );
};

export default NewProjectModal;
