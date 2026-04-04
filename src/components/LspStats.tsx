import { useState, useEffect } from "react";
import { cn } from "../lib/utils";
import { subscribeToLSPStates, LSPStatus, LSPLog } from "../lib/lsp";

const LspStats = () => {
  const [clients, setClients] = useState<any>(new Map());

  useEffect(() => {
    return subscribeToLSPStates((states) => {
      setClients(states);
    });
  }, []);

  const getStatusColor = (status: LSPStatus) => {
    switch (status) {
      case "running":
        return "text-green-400 bg-green-400/10 border-green-400/20";
      case "starting":
        return "text-yellow-400 bg-yellow-400/10 border-yellow-400/20";
      case "error":
        return "text-red-400 bg-red-400/10 border-red-400/20";
      default:
        return "text-zinc-500 bg-zinc-500/10 border-zinc-500/20";
    }
  };

  return (
    <div className="w-auto flex flex-col bg-zinc-900/80 backdrop-blur-sm rounded-lg border border-white/5 shadow-2xl overflow-hidden h-full font-mono">
      <div className="h-8 flex items-center px-4 border-b border-white/5 bg-black/20 shrink-0">
        <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest flex items-center gap-2">
          <span className="text-blue-400/50">󰚗</span>
          LSP Monitor
        </span>
      </div>

      <div className="flex-1 overflow-y-auto no-scrollbar p-3 space-y-6">
        {Array.from(clients.values()).length === 0 ? (
          <div className="text-[10px] text-zinc-600 text-center py-8">
            No active language servers
          </div>
        ) : (
          Array.from(clients.values()).map((client: any) => (
            <div key={client.config.id} className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex flex-col">
                  <span className="text-base font-bold text-zinc-200">
                    {client.config.name}
                  </span>
                  <span className="text-[12px] text-zinc-500">
                    {client.config.command}
                  </span>
                </div>
                <span
                  className={cn(
                    "text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold tracking-tighter",
                    getStatusColor(client.status),
                  )}
                >
                  {client.status}
                </span>
              </div>

              <div className="space-y-1">
                <span className="text-[9px] text-zinc-600 uppercase font-bold tracking-widest">
                  Recent Logs
                </span>
                <div className="bg-black/40 rounded border border-white/5 h-48 overflow-y-auto no-scrollbar p-2 space-y-1">
                  {client.logs.length === 0 ? (
                    <span className="text-[9px] text-zinc-700 italic">
                      Waiting for activity...
                    </span>
                  ) : (
                    client.logs.map((log: LSPLog) => (
                      <div
                        key={log.id}
                        className="text-[9px] leading-relaxed break-all"
                      >
                        <span className="text-zinc-600 mr-1">
                          [
                          {new Date(log.timestamp).toLocaleTimeString([], {
                            hour12: false,
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                          })}
                          ]
                        </span>
                        <span
                          className={
                            log.type === "stderr"
                              ? "text-red-400/80"
                              : "text-zinc-400"
                          }
                        >
                          {log.message}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default LspStats;
