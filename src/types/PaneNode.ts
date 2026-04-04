export type PaneNode =
  | {
      id: string;
      type: "terminal";
    }
  | {
      id: string;
      type: "split";
      direction: "horizontal" | "vertical";
      children: PaneNode[];
      sizes: number[];
    };
