import React, { useState, useEffect, useRef, useMemo } from "react";
import * as fuzzysort from "fuzzysort";
import Modal from "./Modal";
import { cn } from "../lib/utils";

interface FuzzyPickerProps<T> {
  isOpen: boolean;
  onClose: () => void;
  items: T[];
  searchKeys: (keyof T)[];
  onSelect: (item: T) => void;
  placeholder?: string;
  renderItem?: (item: T, isSelected: boolean, highlight?: any) => React.ReactNode;
}

const FuzzyPicker = <T extends Record<string, any>>({
  isOpen,
  onClose,
  items,
  searchKeys,
  onSelect,
  placeholder = "Search...",
  renderItem,
}: FuzzyPickerProps<T>) => {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const filteredResults = useMemo(() => {
    if (!query) {
      return items.map(item => ({ obj: item, score: 0 }));
    }
    
    const goFn = (fuzzysort as any).go || (fuzzysort as any).default?.go;
    if (!goFn) return items.map(item => ({ obj: item, score: 0 }));

    // fuzzysort.go returns a list of results with scores and highlighting info
    return goFn(query, items, {
      keys: searchKeys as string[],
      threshold: -10000, // adjust sensitivity if needed
      limit: 100,
    });
  }, [items, query, searchKeys]);

  useEffect(() => {
    if (isOpen) {
      setQuery("");
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  useEffect(() => {
    const handleWindowFocus = () => {
      if (isOpen) {
        inputRef.current?.focus();
      }
    };

    window.addEventListener("focus", handleWindowFocus);
    return () => window.removeEventListener("focus", handleWindowFocus);
  }, [isOpen]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [filteredResults]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;

      switch (e.key) {
        case "Escape":
          e.preventDefault();
          e.stopPropagation();
          onClose();
          break;
        case "n":
          if (!e.ctrlKey) break;
        case "ArrowDown":
          e.preventDefault();
          if (filteredResults.length > 0) {
            setSelectedIndex((prev) => (prev + 1) % filteredResults.length);
          }
          break;
        case "p":
          if (!e.ctrlKey) break;
        case "ArrowUp":
          e.preventDefault();
          if (filteredResults.length > 0) {
            setSelectedIndex(
              (prev) => (prev - 1 + filteredResults.length) % filteredResults.length,
            );
          }
          break;
        case "Enter":
          e.preventDefault();
          if (filteredResults[selectedIndex]) {
            onSelect(filteredResults[selectedIndex].obj);
          }
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isOpen, filteredResults, selectedIndex, onSelect]);

  useEffect(() => {
    const selectedElement = listRef.current?.children[
      selectedIndex
    ] as HTMLElement;
    if (selectedElement && listRef.current) {
      const container = listRef.current;
      if (selectedElement.offsetTop < container.scrollTop) {
        container.scrollTop = selectedElement.offsetTop;
      } else if (
        selectedElement.offsetTop + selectedElement.offsetHeight >
        container.scrollTop + container.offsetHeight
      ) {
        container.scrollTop =
          selectedElement.offsetTop +
          selectedElement.offsetHeight -
          container.offsetHeight;
      }
    }
  }, [selectedIndex]);

  // Helper to render highlighted text
  const HighlightedText = ({ result, index }: { result: any, index: number }) => {
    // result[index] contains the info for that specific key match
    const highlightFn = (fuzzysort as any).highlight || (fuzzysort as any).default?.highlight;
    
    if (!highlightFn) return <>{result.obj[searchKeys[index]]}</>;

    const highlighted = highlightFn(result[index], (m: string, i: number) => (
      <span key={i} className="text-blue-400 font-black">{m}</span>
    ));
    return <>{highlighted || result.obj[searchKeys[index]]}</>;
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} className="max-h-[60vh]">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-white/5 bg-white/5">
        <span className="text-blue-400 font-bold shrink-0"></span>
        <input
          ref={inputRef}
          type="text"
          className="w-full bg-transparent border-none outline-none text-zinc-200 font-mono text-sm placeholder:text-zinc-500"
          placeholder={placeholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div ref={listRef} className="overflow-y-auto no-scrollbar py-2">
        {filteredResults.length === 0 ? (
          <div className="px-4 py-8 text-center text-zinc-500 font-mono text-xs">
            No results found for "{query}"
          </div>
        ) : (
          filteredResults.map((result, index) => (
            <button
              key={index}
              className={cn(
                "w-full text-left px-4 py-2 flex items-center gap-3 transition-colors font-mono text-[11px]",
                index === selectedIndex
                  ? "bg-blue-400/10 text-blue-400"
                  : "text-zinc-400 hover:bg-white/5",
              )}
              onClick={() => onSelect(result.obj)}
            >
              <div className="flex-1 truncate">
                {renderItem
                  ? renderItem(result.obj, index === selectedIndex, result)
                  : <HighlightedText result={result} index={0} />}
              </div>
              {index === selectedIndex && (
                <span className="text-[10px] uppercase font-bold opacity-30 shrink-0">
                  ↵ Select
                </span>
              )}
            </button>
          ))
        )}
      </div>

      <div className="px-4 py-2 border-t border-white/5 flex items-center justify-between text-[10px] text-zinc-600 font-mono uppercase tracking-widest bg-black/20 shrink-0">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1">
            <span className="text-zinc-400">↑↓ / ^N^P</span> Navigate
          </span>
          <span className="flex items-center gap-1">
            <span className="text-zinc-400">↵</span> Select
          </span>
        </div>
        <span className="flex items-center gap-1">
          Esc <span className="text-zinc-400">Close</span>
        </span>
      </div>
    </Modal>
  );
};

export default FuzzyPicker;
