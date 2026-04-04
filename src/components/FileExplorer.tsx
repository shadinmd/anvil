import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { cn } from "../lib/utils";

interface FileNode {
  name: string;
  path: string;
  relative_path: string;
  is_dir: boolean;
  children?: FileNode[];
}

interface FileExplorerProps {
  projectPath: string;
  onFileSelect: (path: string) => void;
}

const getFileIcon = (name: string, isDir: boolean, isExpanded: boolean) => {
  if (isDir) {
    return {
      icon: isExpanded ? "󰉖" : "󰉋",
      color: "text-blue-400/60",
    };
  }

  const ext = name.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "ts":
    case "tsx":
      return { icon: "󰛦", color: "text-blue-400" };
    case "js":
    case "jsx":
      return { icon: "󰠄", color: "text-yellow-400/80" };
    case "rs":
      return { icon: "󱘗", color: "text-orange-500/80" };
    case "json":
      return { icon: "\ueb0f", color: "text-yellow-200/70" };
    case "md":
      return { icon: "󰍔", color: "text-blue-300/70" };
    case "css":
      return { icon: "󰌜", color: "text-blue-400/80" };
    case "html":
      return { icon: "󰌝", color: "text-orange-400/80" };
    case "toml":
      return { icon: "󱁆", color: "text-zinc-400" };
    case "lock":
      return { icon: "󰌾", color: "text-zinc-500" };
    case "png":
    case "jpg":
    case "jpeg":
    case "svg":
      return { icon: "󰥶", color: "text-purple-400/70" };
    default:
      return { icon: "󰈔", color: "text-zinc-500" };
  }
};

const FileExplorer = ({ projectPath, onFileSelect }: FileExplorerProps) => {
  const [files, setFiles] = useState<FileNode[]>([]);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());

  useEffect(() => {
    const fetchFiles = async () => {
      try {
        const result: FileNode[] = await invoke("list_files_recursive", {
          path: projectPath,
        });
        setFiles(result);
      } catch (e) {
        console.error("Failed to fetch files:", e);
      }
    };

    if (projectPath) {
      fetchFiles();
    }
  }, [projectPath]);

  const toggleDir = (path: string) => {
    const newExpanded = new Set(expandedDirs);
    if (newExpanded.has(path)) {
      newExpanded.delete(path);
    } else {
      newExpanded.add(path);
    }
    setExpandedDirs(newExpanded);
  };

  const renderNode = (node: FileNode, level: number = 0) => {
    const isExpanded = expandedDirs.has(node.path);
    const { icon, color } = getFileIcon(node.name, node.is_dir, isExpanded);

    return (
      <div key={node.path}>
        <div
          className={cn(
            "flex items-center gap-2 px-3 py-1/2 cursor-pointer hover:bg-blue-400/5 transition-all text-[11px] font-mono whitespace-nowrap group",
            node.is_dir ? "text-zinc-300" : "text-zinc-400 hover:text-zinc-200",
          )}
          style={{ paddingLeft: `${level * 12 + 12}px` }}
          onClick={() => {
            if (node.is_dir) {
              toggleDir(node.path);
            } else {
              onFileSelect(node.path);
            }
          }}
        >
          <span
            className={cn(
              "w-4 transition-colors text-lg font-bold flex items-center justify-center",
              color,
              !node.is_dir && "opacity-80 group-hover:opacity-100",
            )}
          >
            {icon}
          </span>
          <span className="truncate tracking-tight">{node.name}</span>
        </div>
        {node.is_dir && isExpanded && node.children && (
          <div className="border-l border-white/[0.03] ml-[10px]">
            {node.children.map((child) => renderNode(child, level + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="w-auto flex-col bg-zinc-900/80 backdrop-blur-sm rounded-lg border border-white/5 shadow-2xl overflow-hidden h-full"
      style={{
        fontFamily: "'Hack Nerd Font Mono', 'Hack Nerd Font', monospace",
      }}
    >
      <div className="h-8 flex items-center px-4 border-b border-white/5 bg-black/20 shrink-0">
        <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest flex items-center gap-2">
          <span className="text-blue-400/50">󰙅</span>
          Explorer
        </span>
      </div>
      <div className="flex-1 overflow-y-auto py-2 no-scrollbar">
        {files.length === 0 ? (
          <div className="px-4 py-4 text-[10px] text-zinc-600 font-mono">
            Loading project files...
          </div>
        ) : (
          files.map((file) => renderNode(file))
        )}
      </div>
    </div>
  );
};

export default FileExplorer;
