
import {
  useState,
  useEffect,
  useRef,
  useCallback,
} from "react";

import {
  createId,
  detectLanguage,
  validateName,
  ensureUniqueName,
  getDescendants,
  validateWorkspace,
  createInitialWorkspace,
  loadWorkspace,
  saveWorkspace,
  exportWorkspaceZip,
  downloadBlob,
  MAX_FILE_SIZE,
  MAX_FILES,
} from "../services/workspaceStorage";

export default function useWorkspace({
  legacyCodes,
  preferredLanguage,
  autoSave,
}) {
  const [workspace, setWorkspace] = useState(
    () =>
      createInitialWorkspace(
        legacyCodes,
        preferredLanguage
      )
  );

  const [ready, setReady] = useState(false);

  const [status, setStatus] = useState(
    "Loading workspace..."
  );

  const [error, setError] = useState("");

  const [exporting, setExporting] =
    useState(false);

  const currentRef = useRef(workspace);

  const initialRef = useRef({
    legacyCodes,
    preferredLanguage,
  });

  const readyRef = useRef(false);
  const autoSaveRef = useRef(autoSave);
  const revisionRef = useRef(0);
  const savedRevisionRef = useRef(0);

  autoSaveRef.current = autoSave;

  // ======================================
  // LOAD EXISTING WORKSPACE
  // ======================================

  useEffect(() => {
    let cancelled = false;

    loadWorkspace(
      initialRef.current.legacyCodes,
      initialRef.current.preferredLanguage
    )
      .then((stored) => {
        if (cancelled) return;

        currentRef.current = stored;

        readyRef.current = true;

        setWorkspace(stored);
        setReady(true);
        setStatus("Saved locally");
      })
      .catch((failure) => {
        if (cancelled) return;

        setError(failure.message);

        setStatus("Storage unavailable");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // ======================================
  // PERSISTENCE
  // ======================================

  const persist = useCallback(async () => {
    if (!readyRef.current) {
      return false;
    }

    const revision = revisionRef.current;

    const snapshot = currentRef.current;

    setStatus("Saving workspace...");

    try {
      await saveWorkspace(snapshot);

      savedRevisionRef.current = Math.max(
        savedRevisionRef.current,
        revision
      );

      if (
        revisionRef.current ===
        savedRevisionRef.current
      ) {
        setStatus("Saved locally");
      } else {
        setStatus("Unsaved changes");
      }

      return true;

    } catch (failure) {
      setError(
        "Workspace save failed: " +
        failure.message
      );

      setStatus("Not saved");

      return false;
    }
  }, []);

  // Save immediately after each accepted
  // workspace operation when auto-save is on.
  // The storage service serializes writes.

  const commit = useCallback(
    (updater, forceSave = false) => {
      if (!readyRef.current) {
        return false;
      }

      try {
        const previous = currentRef.current;

        const updated = updater(previous);

        if (updated === previous) {
          return true;
        }

        const next = {
          ...updated,
          updatedAt: Date.now(),
        };

        validateWorkspace(next);

        currentRef.current = next;

        revisionRef.current += 1;

        setWorkspace(next);

        setError("");

        setStatus("Unsaved changes");

        if (
          autoSaveRef.current ||
          forceSave
        ) {
          void persist();
        }

        return true;

      } catch (failure) {
        setError(failure.message);
        return false;
      }
    },
    [persist]
  );

  useEffect(() => {
    if (ready && autoSave) {
      void persist();
    }
  }, [ready, autoSave, persist]);

  useEffect(() => {
    function onBeforeUnload(event) {
      if (
        revisionRef.current !==
        savedRevisionRef.current
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    }

    window.addEventListener(
      "beforeunload",
      onBeforeUnload
    );

    return () => {
      window.removeEventListener(
        "beforeunload",
        onBeforeUnload
      );
    };
  }, []);

  // ======================================
  // DERIVED WORKSPACE DATA
  // ======================================

  const nodes = workspace.nodes;

  const activeFile =
    nodes.find(
      (node) =>
        node.id === workspace.activeId &&
        node.kind === "file"
    ) || null;

  const openFiles = workspace.openIds
    .map((id) =>
      nodes.find(
        (node) =>
          node.id === id &&
          node.kind === "file"
      )
    )
    .filter(Boolean);

  const folders = nodes.filter(
    (node) => node.kind === "folder"
  );

  // ======================================
  // OPEN / CLOSE FILES
  // ======================================

  function openFile(id) {
    return commit((previous) => {
      const file = previous.nodes.find(
        (node) =>
          node.id === id &&
          node.kind === "file"
      );

      if (!file) return previous;

      return {
        ...previous,

        activeId: id,

        selectedFolderId: file.parentId,

        openIds: previous.openIds.includes(id)
          ? previous.openIds
          : [...previous.openIds, id],
      };
    });
  }

  function closeFile(id) {
    return commit((previous) => {
      const remaining = previous.openIds.filter(
        (value) => value !== id
      );

      return {
        ...previous,

        openIds: remaining,

        activeId:
          previous.activeId === id
            ? remaining.at(-1) || null
            : previous.activeId,
      };
    });
  }

  function updateFile(id, content) {
    return commit((previous) => {
      const current = previous.nodes.find(
        (node) =>
          node.id === id &&
          node.kind === "file"
      );

      if (
        !current ||
        current.content === content
      ) {
        return previous;
      }

      return {
        ...previous,

        nodes: previous.nodes.map(
          (node) =>
            node.id === id
              ? {
                  ...node,
                  content,
                  updatedAt: Date.now(),
                }
              : node
        ),
      };
    });
  }

  // ======================================
  // FOLDER MANAGEMENT
  // ======================================

  function selectFolder(id) {
    return commit((previous) => {
      if (
        id !== null &&
        !previous.nodes.some(
          (node) =>
            node.id === id &&
            node.kind === "folder"
        )
      ) {
        return previous;
      }

      return {
        ...previous,
        selectedFolderId: id,
      };
    });
  }

  function toggleFolder(id) {
    return commit((previous) => {
      const expanded =
        previous.expandedIds.includes(id);

      return {
        ...previous,

        selectedFolderId: id,

        expandedIds: expanded
          ? previous.expandedIds.filter(
              (value) => value !== id
            )
          : [...previous.expandedIds, id],
      };
    });
  }

  function createFolder(
    name,
    parentId = currentRef.current.selectedFolderId
  ) {
    return commit((previous) => {
      const clean = validateName(name);

      ensureUniqueName(
        previous.nodes,
        parentId,
        clean
      );

      const id = createId();

      return {
        ...previous,

        nodes: [
          ...previous.nodes,
          {
            id,
            parentId,
            kind: "folder",
            name: clean,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
        ],

        expandedIds: [
          ...new Set([
            ...previous.expandedIds,
            id,
            ...(parentId ? [parentId] : []),
          ]),
        ],

        selectedFolderId: id,
      };
    });
  }

  // ======================================
  // FILE CREATION
  // ======================================

  function createFile(
    name,
    parentId = currentRef.current.selectedFolderId,
    content = ""
  ) {
    return commit((previous) => {
      const clean = validateName(name);

      const language =
        detectLanguage(clean);

      if (!language) {
        throw new Error(
          "Supported extensions: .py, .js, .c, .cpp, .cc, .cxx, .java, .txt, .md and .json."
        );
      }

      ensureUniqueName(
        previous.nodes,
        parentId,
        clean
      );

      const id = createId();

      return {
        ...previous,

        nodes: [
          ...previous.nodes,
          {
            id,
            parentId,
            kind: "file",
            name: clean,
            language,
            content,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
        ],

        activeId: id,

        openIds: [
          ...previous.openIds,
          id,
        ],

        selectedFolderId: parentId,

        expandedIds: [
          ...new Set([
            ...previous.expandedIds,
            ...(parentId ? [parentId] : []),
          ]),
        ],
      };
    });
  }

  // ======================================
  // RENAME
  // ======================================

  function renameNode(id, name) {
    return commit((previous) => {
      const node = previous.nodes.find(
        (item) => item.id === id
      );

      if (!node) return previous;

      const clean = validateName(name);

      ensureUniqueName(
        previous.nodes,
        node.parentId,
        clean,
        id
      );

      const language =
        node.kind === "file"
          ? detectLanguage(clean)
          : undefined;

      if (
        node.kind === "file" &&
        !language
      ) {
        throw new Error(
          "Unsupported file extension."
        );
      }

      return {
        ...previous,

        nodes: previous.nodes.map(
          (item) =>
            item.id === id
              ? {
                  ...item,

                  name: clean,

                  ...(node.kind === "file"
                    ? { language }
                    : {}),

                  updatedAt: Date.now(),
                }
              : item
        ),
      };
    });
  }

  // ======================================
  // MOVE
  // ======================================

  function moveNode(id, targetFolderId) {
    return commit((previous) => {
      const node = previous.nodes.find(
        (item) => item.id === id
      );

      if (!node) return previous;

      if (
        node.parentId === targetFolderId
      ) {
        return previous;
      }

      const descendants = getDescendants(
        previous.nodes,
        id
      );

      if (
        descendants.has(targetFolderId)
      ) {
        throw new Error(
          "A folder cannot be moved inside itself or its subfolders."
        );
      }

      ensureUniqueName(
        previous.nodes,
        targetFolderId,
        node.name,
        id
      );

      return {
        ...previous,

        nodes: previous.nodes.map(
          (item) =>
            item.id === id
              ? {
                  ...item,
                  parentId: targetFolderId,
                  updatedAt: Date.now(),
                }
              : item
        ),

        expandedIds: [
          ...new Set([
            ...previous.expandedIds,
            ...(targetFolderId
              ? [targetFolderId]
              : []),
          ]),
        ],
      };
    });
  }

  // ======================================
  // DELETE
  // ======================================

  function deleteNode(id) {
    return commit((previous) => {
      const removedIds = getDescendants(
        previous.nodes,
        id
      );

      const remainingTabs =
        previous.openIds.filter(
          (value) => !removedIds.has(value)
        );

      return {
        ...previous,

        nodes: previous.nodes.filter(
          (node) => !removedIds.has(node.id)
        ),

        openIds: remainingTabs,

        activeId: removedIds.has(
          previous.activeId
        )
          ? remainingTabs.at(-1) || null
          : previous.activeId,

        expandedIds:
          previous.expandedIds.filter(
            (value) => !removedIds.has(value)
          ),

        selectedFolderId: removedIds.has(
          previous.selectedFolderId
        )
          ? null
          : previous.selectedFolderId,
      };
    });
  }

  // ======================================
  // IMPORT SOURCE FILES
  // ======================================

  async function importFiles(
    fileList,
    parentId =
      currentRef.current.selectedFolderId
  ) {
    if (!readyRef.current) return false;

    try {
      const files = Array.from(fileList);

      if (
        currentRef.current.nodes.length +
          files.length >
        MAX_FILES
      ) {
        throw new Error(
          "Too many files for this workspace."
        );
      }

      const imported = [];

      for (const file of files) {
        const name = validateName(file.name);

        const language = detectLanguage(name);

        if (!language) {
          throw new Error(
            `Unsupported file: ${name}`
          );
        }

        if (file.size > MAX_FILE_SIZE) {
          throw new Error(
            `${name} exceeds the import size limit.`
          );
        }

        imported.push({
          id: createId(),
          parentId,
          kind: "file",
          name,
          language,
          content: await file.text(),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
      }

      if (!imported.length) return true;

      return commit((previous) => {
        const nextNodes = [
          ...previous.nodes,
        ];

        for (const file of imported) {
          ensureUniqueName(
            nextNodes,
            parentId,
            file.name
          );

          nextNodes.push(file);
        }

        return {
          ...previous,

          nodes: nextNodes,

          openIds: [
            ...previous.openIds,
            ...imported.map(
              (file) => file.id
            ),
          ],

          activeId: imported.at(-1).id,

          expandedIds: [
            ...new Set([
              ...previous.expandedIds,
              ...(parentId ? [parentId] : []),
            ]),
          ],
        };
      });

    } catch (failure) {
      setError(failure.message);
      return false;
    }
  }

  // ======================================
  // DOWNLOAD / EXPORT
  // ======================================

  function downloadFile(id) {
    const file = currentRef.current.nodes.find(
      (node) =>
        node.id === id &&
        node.kind === "file"
    );

    if (!file) return;

    downloadBlob(
      new Blob(
        [file.content],
        {
          type: "text/plain;charset=utf-8",
        }
      ),

      file.name
    );
  }

  async function exportZip() {
    if (exporting || !readyRef.current) {
      return;
    }

    setExporting(true);

    try {
      await exportWorkspaceZip(
        currentRef.current
      );

      setError("");

    } catch (failure) {
      setError(
        "Workspace export failed: " +
        failure.message
      );

    } finally {
      setExporting(false);
    }
  }

  return {
    workspace,
    nodes,
    folders,
    activeFile,
    openFiles,
    ready,
    status,
    error,
    exporting,

    openFile,
    closeFile,
    updateFile,

    selectFolder,
    toggleFolder,

    createFolder,
    createFile,

    renameNode,
    moveNode,
    deleteNode,

    importFiles,
    downloadFile,
    exportZip,

    save: persist,

    clearError: () => setError(""),
  };
}
