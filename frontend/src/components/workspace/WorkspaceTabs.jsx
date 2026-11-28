
import {
  FileCode,
  FileText,
  X,
  FolderOpen,
} from "lucide-react";

import {
  getNodePath,
} from "../../services/workspaceStorage";

import "./Workspace.css";

const COLORS = {
  python: "#5795d5",
  node: "#e3c54c",
  c: "#659ad2",
  cpp: "#7598e8",
  java: "#e09a55",
  plaintext: "#94a3b8",
};

export default function WorkspaceTabs({
  manager,
  busy,
}) {
  const {
    openFiles,
    activeFile,
    nodes,
  } = manager;

  return (
    <div
      className="ws-tabs"
      aria-label="Open workspace files"
    >
      {!openFiles.length && (
        <div className="ws-no-tabs">
          <FolderOpen size={15} />

          No open files
        </div>
      )}

      {openFiles.map((file) => {
        const active =
          activeFile?.id === file.id;

        const Icon =
          file.language === "plaintext"
            ? FileText
            : FileCode;

        return (
          <div
            key={file.id}
            className={
              `ws-tab ${
                active ? "active" : ""
              }`
            }
          >
            <button
              type="button"
              className="ws-tab-main"
              title={getNodePath(
                nodes,
                file.id
              )}
              aria-pressed={active}
              disabled={busy}
              onClick={() =>
                manager.openFile(file.id)
              }
            >
              <Icon
                size={15}
                style={{
                  color: COLORS[file.language],
                }}
              />

              <span>{file.name}</span>
            </button>

            <button
              type="button"
              className="ws-tab-close"
              title={`Close ${file.name}`}
              aria-label={`Close ${file.name}`}
              disabled={busy}
              onClick={() =>
                manager.closeFile(file.id)
              }
            >
              <X size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
