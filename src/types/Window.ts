import { PaneNode } from "./PaneNode";

export type Window = {
  id: string;
  name: string;
  type: "vim" | "terminal" | "editor";
  rootPane: PaneNode;
};
