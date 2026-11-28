
import {
  useState,
  useRef,
} from "react";

import {
  Folder,
  FolderOpen,
  FolderPlus,
  FilePlus,
  FileCode,
  FileText,
  ChevronRight,
  ChevronDown,
  Search,
  MoreHorizontal,
  Pencil,
  Trash2,
  Download,
  Upload,
  Archive,
  X,
  FolderInput,
  Save,
  Loader2,
  AlertCircle,
} from "lucide-react";

import {
  getNodePath,
  getDescendants,
} from "../../services/workspaceStorage";

import "./Workspace.css";

const FILE_COLORS = {
  python: "#5795d5",
  node: "#e3c54c",
  c: "#659ad2",
  cpp: "#7598e8",
  java: "#e09a55",
  plaintext: "#94a3b8",
};

function ExplorerButton({
  icon: Icon,
  label,
  onClick,
  disabled,
}) {
  return (
    <button
      type="button"
      className="ws-icon-button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon size={15} />
    </button>
  );
}

export default function WorkspaceExplorer({
  manager,
  busy,
}) {
  const [search, setSearch] =
    useState("");

  const [menuId, setMenuId] =
    useState(null);

  const [dialog, setDialog] =
    useState(null);

  const [name, setName] =
    useState("");

  const [target, setTarget] =
    useState("");

  const [importing, setImporting] =
    useState(false);

  const importRef = useRef(null);

  const {
    workspace,
    nodes,
    folders,
    activeFile,
    ready,
    error,
    exporting,
    status,
  } = manager;

  const disabled =
    busy || importing || !ready;

  const query =
    search.trim().toLowerCase();

  const searchResults = nodes.filter(
    (node) =>
      node.kind === "file" &&
      node.name.toLowerCase().includes(query)
  );

  function showDialog(type, node = null) {
    if (disabled) return;

    setMenuId(null);

    manager.clearError();

    setDialog({
      type,
      node,
    });

    setName(
      type === "rename"
        ? node.name
        : ""
    );

    setTarget(
      node?.parentId || ""
    );
  }

  function submitDialog(event) {
    event.preventDefault();

    if (disabled || !dialog) return;

    let success = false;

    if (dialog.type === "folder") {
      success = manager.createFolder(name);
    }

    if (dialog.type === "file") {
      success = manager.createFile(name);
    }

    if (dialog.type === "rename") {
      success = manager.renameNode(
        dialog.node.id,
        name
      );
    }

    if (dialog.type === "move") {
      success = manager.moveNode(
        dialog.node.id,
        target || null
      );
    }

    if (success) {
      setDialog(null);
    }
  }

  function deleteItem(node) {
    if (disabled) return;

    setMenuId(null);

    const message =
      node.kind === "folder"
        ? `Delete "${node.name}" and all files and subfolders inside it?`
        : `Delete "${node.name}"?`;

    if (window.confirm(message)) {
      manager.deleteNode(node.id);
    }
  }

  async function handleImport(event) {
    const files = Array.from(
      event.target.files || []
    );

    event.target.value = "";

    if (
      disabled ||
      !files.length
    ) {
      return;
    }

    setImporting(true);

    try {
      await manager.importFiles(files);
    } finally {
      setImporting(false);
    }
  }

  function renderNode(node, depth) {
    const isFolder =
      node.kind === "folder";

    const expanded =
      workspace.expandedIds.includes(
        node.id
      );

    const selected = isFolder
      ? workspace.selectedFolderId === node.id
      : activeFile?.id === node.id;

    const FileIcon =
      node.language === "plaintext"
        ? FileText
        : FileCode;

    return (
      <div
        className="ws-tree-item"
        key={node.id}
      >
        <div
          className={
            `ws-tree-row ${
              selected ? "selected" : ""
            }`
          }
          style={{
            paddingLeft: 8 + depth * 14,
          }}
        >
          <button
            type="button"
            className="ws-tree-main"
            disabled={disabled}
            title={getNodePath(
              nodes,
              node.id
            )}
            onClick={() =>
              isFolder
                ? manager.toggleFolder(node.id)
                : manager.openFile(node.id)
            }
          >
            {isFolder ? (
              expanded ? (
                <ChevronDown size={13} />
              ) : (
                <ChevronRight size={13} />
              )
            ) : (
              <span className="ws-tree-indent" />
            )}

            {isFolder ? (
              expanded ? (
                <FolderOpen
                  size={16}
                  className="ws-folder-icon"
                />
              ) : (
                <Folder
                  size={16}
                  className="ws-folder-icon"
                />
              )
            ) : (
              <FileIcon
                size={15}
                style={{
                  color:
                    FILE_COLORS[node.language] ||
                    "#94a3b8",
                }}
              />
            )}

            <span className="ws-node-name">
              {node.name}
            </span>
          </button>

          <ExplorerButton
            icon={MoreHorizontal}
            label={`Options for ${node.name}`}
            disabled={disabled}
            onClick={() =>
              setMenuId(
                menuId === node.id
                  ? null
                  : node.id
              )
            }
          />
        </div>

        {menuId === node.id && (
          <div
            className="ws-node-menu"
            style={{
              marginLeft: 8 + depth * 14,
            }}
          >
            <button
              type="button"
              onClick={() =>
                showDialog("rename", node)
              }
            >
              <Pencil size={13} />
              Rename
            </button>

            <button
              type="button"
              onClick={() =>
                showDialog("move", node)
              }
            >
              <FolderInput size={13} />
              Move
            </button>

            {!isFolder && (
              <button
                type="button"
                onClick={() => {
                  manager.downloadFile(node.id);
                  setMenuId(null);
                }}
              >
                <Download size={13} />
                Download
              </button>
            )}

            <button
              type="button"
              className="danger"
              onClick={() =>
                deleteItem(node)
              }
            >
              <Trash2 size={13} />
              Delete
            </button>
          </div>
        )}

        {isFolder && expanded && (
          <div>
            {renderChildren(
              node.id,
              depth + 1
            )}
          </div>
        )}
      </div>
    );
  }

  function renderChildren(parentId, depth) {
    return nodes
      .filter(
        (node) =>
          node.parentId === parentId
      )
      .sort((a, b) => {
        if (a.kind !== b.kind) {
          return a.kind === "folder"
            ? -1
            : 1;
        }

        return a.name.localeCompare(b.name);
      })
      .map((node) =>
        renderNode(node, depth)
      );
  }

  const excludedFolders =
    dialog?.type === "move"
      ? getDescendants(
          nodes,
          dialog.node.id
        )
      : new Set();

  return (
    <section className="ws-explorer">
      <div className="ws-heading">
        <span>WORKSPACE</span>

        <div className="ws-heading-actions">
          <ExplorerButton
            icon={FilePlus}
            label="New file"
            disabled={disabled}
            onClick={() =>
              showDialog("file")
            }
          />

          <ExplorerButton
            icon={FolderPlus}
            label="New folder"
            disabled={disabled}
            onClick={() =>
              showDialog("folder")
            }
          />

          <ExplorerButton
            icon={Upload}
            label="Import source files"
            disabled={disabled}
            onClick={() =>
              importRef.current?.click()
            }
          />

          <ExplorerButton
            icon={Archive}
            label="Export workspace ZIP"
            disabled={
              disabled || exporting
            }
            onClick={manager.exportZip}
          />
        </div>
      </div>

      <input
        ref={importRef}
        type="file"
        multiple
        hidden
        accept=".py,.js,.c,.cpp,.cc,.cxx,.java,.txt,.md,.json"
        onChange={handleImport}
      />

      <div className="ws-search">
        <Search size={14} />

        <input
          value={search}
          placeholder="Search files..."
          aria-label="Search workspace files"
          onChange={(event) =>
            setSearch(event.target.value)
          }
        />

        {search && (
          <ExplorerButton
            icon={X}
            label="Clear search"
            onClick={() =>
              setSearch("")
            }
          />
        )}
      </div>

      <button
        type="button"
        className={
          `ws-root ${
            workspace.selectedFolderId === null
              ? "selected"
              : ""
          }`
        }
        disabled={disabled}
        onClick={() =>
          manager.selectFolder(null)
        }
      >
        <FolderOpen size={15} />
        MY WORKSPACE
      </button>

      <div className="ws-tree">
        {!ready ? (
          <div className="ws-empty">
            {error ? (
              <AlertCircle size={20} />
            ) : (
              <Loader2
                size={20}
                className="spin"
              />
            )}

            {error
              ? "Workspace storage unavailable."
              : "Loading workspace..."}
          </div>
        ) : query ? (
          <>
            <div className="ws-search-count">
              {searchResults.length} matches
            </div>

            {searchResults.map((node) => (
              <div key={node.id}>
                {renderNode(node, 0)}

                <div className="ws-search-path">
                  {getNodePath(nodes, node.id)}
                </div>
              </div>
            ))}
          </>
        ) : nodes.length ? (
          renderChildren(null, 0)
        ) : (
          <div className="ws-empty">
            <FolderOpen size={25} />

            Create your first folder or file.
          </div>
        )}
      </div>

      <div className="ws-footer">
        <div className="ws-storage-status">
          <Save size={13} />

          <span>{status}</span>

          <ExplorerButton
            icon={Save}
            label="Save workspace"
            disabled={!ready}
            onClick={manager.save}
          />
        </div>

        <small>
          {nodes.filter(
            (node) => node.kind === "file"
          ).length} files · {folders.length} folders
        </small>

        {exporting && (
          <small>
            Exporting workspace...
          </small>
        )}
      </div>

      {error && (
        <div
          className="ws-error"
          role="alert"
        >
          <AlertCircle size={15} />

          <span>{error}</span>

          <ExplorerButton
            icon={X}
            label="Dismiss workspace error"
            onClick={manager.clearError}
          />
        </div>
      )}

      {dialog && (
        <div
          className="ws-modal-overlay"
          onClick={() =>
            setDialog(null)
          }
        >
          <form
            className="ws-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Workspace operation"
            onClick={(event) =>
              event.stopPropagation()
            }
            onSubmit={submitDialog}
          >
            <div className="ws-modal-heading">
              <strong>
                {{
                  file: "Create new file",
                  folder: "Create new folder",
                  rename: "Rename item",
                  move: "Move item",
                }[dialog.type]}
              </strong>

              <ExplorerButton
                icon={X}
                label="Close dialog"
                onClick={() =>
                  setDialog(null)
                }
              />
            </div>

            {dialog.type === "move" ? (
              <label>
                Destination folder

                <select
                  value={target}
                  onChange={(event) =>
                    setTarget(event.target.value)
                  }
                >
                  <option value="">
                    My Workspace (root)
                  </option>

                  {folders
                    .filter(
                      (folder) =>
                        !excludedFolders.has(
                          folder.id
                        )
                    )
                    .map((folder) => (
                      <option
                        key={folder.id}
                        value={folder.id}
                      >
                        {getNodePath(
                          nodes,
                          folder.id
                        )}
                      </option>
                    ))}
                </select>
              </label>
            ) : (
              <label>
                {dialog.type === "folder"
                  ? "Folder name"
                  : "Name"}

                <input
                  autoFocus
                  required
                  maxLength={100}
                  value={name}
                  placeholder={
                    dialog.type === "file"
                      ? "example.py"
                      : "Enter name"
                  }
                  onChange={(event) =>
                    setName(event.target.value)
                  }
                  onKeyDown={(event) => {
                    if (
                      event.key === "Escape"
                    ) {
                      setDialog(null);
                    }
                  }}
                />
              </label>
            )}

            {dialog.type === "file" && (
              <small>
                The programming language is
                detected from the file extension.
              </small>
            )}

            {error && (
              <p className="ws-dialog-error">
                {error}
              </p>
            )}

            <div className="ws-modal-actions">
              <button
                type="button"
                className="ws-secondary"
                onClick={() =>
                  setDialog(null)
                }
              >
                Cancel
              </button>

              <button
                type="submit"
                className="ws-primary"
                disabled={disabled}
              >
                {dialog.type === "rename"
                  ? "Rename"
                  : dialog.type === "move"
                    ? "Move"
                    : "Create"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
