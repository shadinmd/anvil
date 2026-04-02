import { FC, Fragment } from "react";
import {
  Panel,
  Group as PanelGroup,
  Separator as PanelResizeHandle,
} from "react-resizable-panels";
import { PaneNode } from "../store";
import Terminal from "./Terminal";

interface PaneRendererProps {
  node: PaneNode;
}

const PaneRenderer: FC<PaneRendererProps> = ({ node }) => {
  if (node.type === "terminal") {
    return <Terminal paneId={node.id} />;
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
                className={`transition-colors duration-200 bg-gray-800 hover:bg-blue-500 ${node.direction === "horizontal" ? "w-1" : "h-1"}`}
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
