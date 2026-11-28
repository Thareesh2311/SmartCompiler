
import { openDB } from "idb";

const DATABASE_NAME = "smartcompiler-workspace-db";
const DATABASE_VERSION = 1;
const STORE_NAME = "workspace";
const WORKSPACE_KEY = "current";

export const MAX_FILES = 500;
export const MAX_FILE_SIZE = 500000;
export const MAX_WORKSPACE_SIZE = 10000000;

export const EXTENSIONS = {
  py: "python",
  js: "node",
  c: "c",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  java: "java",
  txt: "plaintext",
  md: "plaintext",
  json: "plaintext",
};

export const LANGUAGE_EXTENSIONS = {
  python: ".py",
  node: ".js",
  c: ".c",
  cpp: ".cpp",
  java: ".java",
};

let databasePromise = null;
let writeQueue = Promise.resolve();

function getDatabase() {
  if (!databasePromise) {
    databasePromise = openDB(
      DATABASE_NAME,
      DATABASE_VERSION,
      {
        upgrade(db) {
          if (
            !db.objectStoreNames.contains(
              STORE_NAME
            )
          ) {
            db.createObjectStore(STORE_NAME);
          }
        },
      }
    ).catch((error) => {
      databasePromise = null;
      throw error;
    });
  }

  return databasePromise;
}

export function createId() {
  return crypto.randomUUID();
}

export function detectLanguage(filename) {
  const extension = filename
    .split(".")
    .pop()
    .toLowerCase();

  return EXTENSIONS[extension] || null;
}

export function validateName(name) {
  const clean = String(name).trim();

  if (
    !clean ||
    clean.length > 100 ||
    clean === "." ||
    clean === ".." ||
    /[<>:"/\\|?*\x00-\x1F]/.test(clean) ||
    /[. ]$/.test(clean) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean)
  ) {
    throw new Error(
      "Enter a valid file or folder name."
    );
  }

  return clean;
}

export function ensureUniqueName(
  nodes,
  parentId,
  name,
  excludedId = null
) {
  const exists = nodes.some(
    (node) =>
      node.parentId === parentId &&
      node.id !== excludedId &&
      node.name.toLowerCase() ===
        name.toLowerCase()
  );

  if (exists) {
    throw new Error(
      "A file or folder with this name already exists."
    );
  }
}

export function getDescendants(nodes, id) {
  const result = new Set([id]);

  let changed = true;

  while (changed) {
    changed = false;

    for (const node of nodes) {
      if (
        result.has(node.parentId) &&
        !result.has(node.id)
      ) {
        result.add(node.id);
        changed = true;
      }
    }
  }

  return result;
}

export function getNodePath(nodes, id) {
  const parts = [];
  const visited = new Set();

  let current = nodes.find(
    (node) => node.id === id
  );

  while (current) {
    if (visited.has(current.id)) {
      throw new Error("Invalid folder hierarchy.");
    }

    visited.add(current.id);
    parts.unshift(current.name);

    current = nodes.find(
      (node) => node.id === current.parentId
    );
  }

  return parts.join("/");
}

export function validateWorkspace(workspace) {
  const nodes = workspace.nodes;

  if (!Array.isArray(nodes)) {
    throw new Error("Invalid workspace.");
  }

  if (nodes.length > MAX_FILES) {
    throw new Error(
      `Workspace supports up to ${MAX_FILES} files and folders.`
    );
  }

  let size = 0;
  const ids = new Set();

  for (const node of nodes) {
    if (
      !node.id ||
      ids.has(node.id) ||
      !["file", "folder"].includes(node.kind)
    ) {
      throw new Error("Invalid workspace entry.");
    }

    ids.add(node.id);
    validateName(node.name);

    ensureUniqueName(
      nodes,
      node.parentId,
      node.name,
      node.id
    );

    if (
      node.parentId !== null &&
      !nodes.some(
        (parent) =>
          parent.id === node.parentId &&
          parent.kind === "folder"
      )
    ) {
      throw new Error("Invalid parent folder.");
    }

    if (node.kind === "file") {
      if (
        typeof node.content !== "string" ||
        !detectLanguage(node.name)
      ) {
        throw new Error("Invalid source file.");
      }

      if (node.content.length > MAX_FILE_SIZE) {
        throw new Error(
          `${node.name} exceeds the file size limit.`
        );
      }

      size += node.content.length;
    }

    getNodePath(nodes, node.id);
  }

  if (size > MAX_WORKSPACE_SIZE) {
    throw new Error(
      "Workspace storage limit reached."
    );
  }

  return workspace;
}

// ========================================
// MIGRATE EXISTING SMARTCOMPILER PROGRAMS
// ========================================

export function createInitialWorkspace(
  legacyCodes,
  preferredLanguage
) {
  const folderId = createId();

  const nodes = [
    {
      id: folderId,
      parentId: null,
      kind: "folder",
      name: "Saved Programs",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  ];

  const filenames = {
    python: "main.py",
    node: "main.js",
    c: "main.c",
    cpp: "main.cpp",
    java: "Main.java",
  };

  for (
    const [language, filename] of
    Object.entries(filenames)
  ) {
    const content = legacyCodes?.[language];

    if (typeof content !== "string") {
      continue;
    }

    nodes.push({
      id: createId(),
      parentId: folderId,
      kind: "file",
      name: filename,
      content,
      language,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }

  const active =
    nodes.find(
      (node) =>
        node.kind === "file" &&
        node.language === preferredLanguage
    ) ||
    nodes.find(
      (node) => node.kind === "file"
    );

  return {
    version: 1,
    nodes,
    activeId: active?.id || null,
    openIds: active ? [active.id] : [],
    expandedIds: [folderId],
    selectedFolderId: folderId,
    updatedAt: Date.now(),
  };
}

export async function loadWorkspace(
  legacyCodes,
  preferredLanguage
) {
  const db = await getDatabase();

  const transaction = db.transaction(
    STORE_NAME,
    "readwrite"
  );

  let workspace = await transaction.store.get(
    WORKSPACE_KEY
  );

  if (!workspace) {
    workspace = createInitialWorkspace(
      legacyCodes,
      preferredLanguage
    );

    validateWorkspace(workspace);

    await transaction.store.put(
      workspace,
      WORKSPACE_KEY
    );
  }

  await transaction.done;

  return validateWorkspace(workspace);
}

export function saveWorkspace(workspace) {
  // Capture an immutable version of the data.
  const snapshot = structuredClone(workspace);

  const operation = writeQueue
    .catch(() => {})
    .then(async () => {
      validateWorkspace(snapshot);

      const db = await getDatabase();

      await db.put(
        STORE_NAME,
        snapshot,
        WORKSPACE_KEY
      );

      return true;
    });

  writeQueue = operation;

  return operation;
}

// ========================================
// DOWNLOAD AND ZIP EXPORT
// ========================================

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");

  link.href = url;
  link.download = filename;

  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

export async function exportWorkspaceZip(
  workspace
) {
  validateWorkspace(workspace);

  const { default: JSZip } = await import(
    "jszip"
  );

  const zip = new JSZip();

  for (const node of workspace.nodes) {
    const path = getNodePath(
      workspace.nodes,
      node.id
    );

    if (node.kind === "folder") {
      zip.folder(path);
    } else {
      zip.file(path, node.content);
    }
  }

  const blob = await zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
  });

  downloadBlob(
    blob,
    `SmartCompiler-Workspace-${new Date()
      .toISOString()
      .slice(0, 10)}.zip`
  );
}
