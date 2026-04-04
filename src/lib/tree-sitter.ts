import { invoke } from "@tauri-apps/api/core";

export const tokenTypes = [
  "comment",
  "string",
  "keyword",
  "number",
  "regexp",
  "operator",
  "namespace",
  "type",
  "struct",
  "class",
  "interface",
  "enum",
  "typeParameter",
  "function",
  "method",
  "macro",
  "variable",
  "parameter",
  "property",
];

export const tokenModifiers = [
  "declaration",
  "definition",
  "readonly",
  "static",
  "deprecated",
  "abstract",
  "async",
  "modification",
  "documentation",
  "defaultLibrary",
];

export const legend = {
  tokenTypes,
  tokenModifiers,
};

export const createSemanticTokensProvider = (language: string) => {
  return {
    getLegend: () => legend,
    provideDocumentSemanticTokens: async (model: any) => {
      const content = model.getValue();
      try {
        const tokens = await invoke<number[]>("get_semantic_tokens", {
          language,
          content,
        });
        return {
          data: new Uint32Array(tokens),
          resultId: undefined,
        };
      } catch (e) {
        console.error("Failed to get semantic tokens:", e);
        return {
          data: new Uint32Array([]),
          resultId: undefined,
        };
      }
    },
    releaseDocumentSemanticTokens: () => {},
  };
};
