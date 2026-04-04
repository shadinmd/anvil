import { FC, Fragment } from "react";
import {
  Panel,
  Group as PanelGroup,
  Separator as PanelResizeHandle,
} from "react-resizable-panels";
import { PaneNode } from "../types/PaneNode";
import Terminal from "./Terminal";
import Editor from "./Editor";
import { useTerminalStore } from "../store";

interface PaneRendererProps {
  node: PaneNode;
}

const PaneRenderer: FC<PaneRendererProps> = ({ node }) => {
  const windowType = useTerminalStore((state) => {
    const activeProject = state.projects.find(
      (p) => p.id === state.activeProjectId,
    );
    const activeWindow = activeProject?.windows.find(
      (w) => w.id === activeProject.activeWindowId,
    );
    return activeWindow?.type || "terminal";
  });

  if (node.type === "terminal") {
    if (windowType === "editor") {
      return <Editor key={node.id} paneId={node.id} />;
    }
    return <Terminal key={node.id} paneId={node.id} />;
  }

  if (node.type === "split") {
    return (
      <PanelGroup orientation={node.direction}>
        {node.children.map((child, index) => (
          <Fragment key={child.id}>
            <Panel
              id={child.id}
              defaultSize={node.sizes[index] ?? 50}
              minSize={10}
            >
              <PaneRenderer node={child} />
            </Panel>
            {index < node.children.length - 1 && (
              <PanelResizeHandle
                className={`transition-colors duration-200 bg-white/5 hover:bg-blue-500/50 ${node.direction === "horizontal" ? "w-px mx-1" : "h-px my-1"}`}
              />
            )}
          </Fragment>
        ))}
      </PanelGroup>
    );
  }

  return null;
};

export default PaneRenderer;
