import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { MonacoLanguageClient } from "monaco-languageclient";
import {
  MessageReader,
  MessageWriter,
  DataCallback,
  Disposable,
  Message,
  PartialMessageInfo,
} from "vscode-jsonrpc";
import { initialize } from "@codingame/monaco-vscode-api";
import "vscode/localExtensionHost";

// Initialize Monaco services
let servicesInitialized = false;
let servicesInitializing: Promise<void> | null = null;

export const ensureServices = async () => {
  if (servicesInitialized) return;
  if (servicesInitializing) return servicesInitializing;

  servicesInitializing = (async () => {
    try {
      await initialize({});
      servicesInitialized = true;
    } catch (e) {
      // If already initialized, we can treat it as success
      if (e instanceof Error && e.message.includes("already initialized")) {
        servicesInitialized = true;
      } else {
        console.error("Failed to initialize VSCode services:", e);
      }
    } finally {
      servicesInitializing = null;
    }
  })();

  return servicesInitializing;
};

export type LSPStatus = "starting" | "running" | "stopped" | "error";

export interface LSPLog {
  id: string;
  type: "stdout" | "stderr";
  message: string;
  timestamp: number;
}

interface ClientState {
  status: LSPStatus;
  logs: LSPLog[];
  config: LSPConfig;
}

const clientStates: Map<string, ClientState> = new Map();
const listeners: Set<(states: Map<string, ClientState>) => void> = new Set();

const notifyListeners = () => {
  listeners.forEach((l) => l(new Map(clientStates)));
};

export const subscribeToLSPStates = (
  callback: (states: Map<string, ClientState>) => void,
) => {
  listeners.add(callback);
  callback(new Map(clientStates));
  return () => {
    listeners.delete(callback);
  };
};

class TauriMessageReader implements MessageReader {
  private callback: DataCallback | undefined;
  private unlistenStdout: (() => void) | undefined;
  private unlistenStderr: (() => void) | undefined;
  private unlistenExit: (() => void) | undefined;
  private _onError = new Set<(error: any) => void>();
  private _onClose = new Set<() => void>();
  private _onPartialMessage = new Set<(info: PartialMessageInfo) => void>();
  private buffer: string = "";

  constructor(private languageId: string) {
    this.init();
  }

  private async init() {
    this.unlistenStdout = await listen<string>(
      `lsp:message:${this.languageId}`,
      (event) => {
        // Add to logs
        const state = clientStates.get(this.languageId);
        if (state) {
          state.logs.push({
            id: Math.random().toString(36).substring(2, 11),
            type: "stdout",
            message: event.payload,
            timestamp: Date.now(),
          });
          if (state.logs.length > 100) state.logs.shift();
          notifyListeners();
        }

        if (this.callback) {
          this.buffer += event.payload;
          this.processBuffer();
        }
      },
    );

    // Also listen for stderr
    this.unlistenStderr = await listen<string>(
      `lsp:stderr:${this.languageId}`,
      (event) => {
        const state = clientStates.get(this.languageId);
        if (state) {
          state.logs.push({
            id: Math.random().toString(36).substring(2, 11),
            type: "stderr",
            message: event.payload,
            timestamp: Date.now(),
          });
          if (state.logs.length > 100) state.logs.shift();
          notifyListeners();
        }
      },
    );

    // Listen for exit
    this.unlistenExit = await listen(`lsp:exit:${this.languageId}`, () => {
      this._onClose.forEach((l) => l());
      const state = clientStates.get(this.languageId);
      if (state) {
        state.status = "stopped";
        notifyListeners();
      }
    });
  }

  private processBuffer() {
    while (true) {
      const match = this.buffer.match(/Content-Length: (\d+)\r\n\r\n/);
      if (!match) break;

      const contentLength = parseInt(match[1], 10);
      const headerLength = match[0].length;
      const startIndex = match.index! + headerLength;

      if (this.buffer.length < startIndex + contentLength) break;

      const messageJson = this.buffer.substring(
        startIndex,
        startIndex + contentLength,
      );
      this.buffer = this.buffer.substring(startIndex + contentLength);

      try {
        const msg = JSON.parse(messageJson) as Message;
        if (this.callback) this.callback(msg);
      } catch (e) {
        console.error("Failed to parse LSP message JSON:", e);
      }
    }
  }

  listen(callback: DataCallback): Disposable {
    this.callback = callback;
    return Disposable.create(() => {
      this.callback = undefined;
    });
  }

  dispose() {
    if (this.unlistenStdout) this.unlistenStdout();
    if (this.unlistenStderr) this.unlistenStderr();
    if (this.unlistenExit) this.unlistenExit();
  }

  onError(listener: (error: any) => void): Disposable {
    this._onError.add(listener);
    return Disposable.create(() => this._onError.delete(listener));
  }

  onClose(listener: () => void): Disposable {
    this._onClose.add(listener);
    return Disposable.create(() => this._onClose.delete(listener));
  }

  onPartialMessage(listener: (info: PartialMessageInfo) => void): Disposable {
    this._onPartialMessage.add(listener);
    return Disposable.create(() => this._onPartialMessage.delete(listener));
  }
}

class TauriMessageWriter implements MessageWriter {
  private _onError = new Set<(error: any) => void>();
  private _onClose = new Set<() => void>();

  constructor(private languageId: string) {}

  async write(msg: any): Promise<void> {
    const message = JSON.stringify(msg);
    const framedMessage = `Content-Length: ${message.length}\r\n\r\n${message}`;
    try {
      await invoke("write_to_lsp", {
        languageId: this.languageId,
        message: framedMessage,
      });
    } catch (e) {
      this._onError.forEach((l) => l(e));
    }
  }

  end() {
    this._onClose.forEach((l) => l());
  }

  dispose() {}

  onError(listener: (error: any) => void): Disposable {
    this._onError.add(listener);
    return Disposable.create(() => this._onError.delete(listener));
  }

  onClose(listener: () => void): Disposable {
    this._onClose.add(listener);
    return Disposable.create(() => this._onClose.delete(listener));
  }
}

export interface LSPConfig {
  id: string;
  name: string;
  command: string;
  args: string[];
  languages: string[];
}

const activeClients: Map<string, MonacoLanguageClient> = new Map();

export const startLanguageClient = async (
  config: LSPConfig,
  projectPath: string,
) => {
  const existingClient = activeClients.get(config.id);
  if (existingClient) {
    if (existingClient.isRunning()) {
      return existingClient;
    } else {
      activeClients.delete(config.id);
    }
  }

  clientStates.set(config.id, {
    status: "starting",
    logs: [],
    config,
  });
  notifyListeners();

  try {
    console.log(`Starting LSP client for ${config.name}...`);
    await ensureServices();

    await invoke("start_lsp", {
      languageId: config.id,
      command: config.command,
      args: config.args,
      cwd: projectPath,
    });

    const reader = new TauriMessageReader(config.id);
    const writer = new TauriMessageWriter(config.id);

    const client = new MonacoLanguageClient({
      name: `${config.name} Language Client`,
      id: config.id,
      clientOptions: {
        documentSelector: config.languages,
      },
      messageTransports: { reader, writer },
    });

    client.start();
    activeClients.set(config.id, client);

    const state = clientStates.get(config.id);
    if (state) {
      state.status = "running";
      notifyListeners();
    }

    console.log(`LSP client for ${config.name} started.`);
    return client;
  } catch (e) {
    console.error(`Failed to start LSP ${config.name}:`, e);
    const state = clientStates.get(config.id);
    if (state) {
      state.status = "error";
      state.logs.push({
        id: Math.random().toString(36).substring(2, 11),
        type: "stderr",
        message: String(e),
        timestamp: Date.now(),
      });
      notifyListeners();
    }
  }
};

export const lspRegistry: LSPConfig[] = [
  {
    id: "rust",
    name: "Rust",
    command: "rust-analyzer",
    args: [],
    languages: ["rust", "rs"],
  },
  {
    id: "typescript",
    name: "TypeScript",
    command: "typescript-language-server",
    args: ["--stdio"],
    languages: ["typescript", "javascript"],
  },
];
