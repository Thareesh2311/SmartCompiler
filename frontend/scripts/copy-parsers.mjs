
import {
  mkdir,
  copyFile,
} from "node:fs/promises";

import path from "node:path";

import {
  fileURLToPath,
} from "node:url";

const root = fileURLToPath(
  new URL("../", import.meta.url)
);

const destination = path.join(
  root,
  "public",
  "parsers"
);

await mkdir(destination, {
  recursive: true,
});

const assets = [
  [
    "node_modules/web-tree-sitter/tree-sitter.wasm",
    "tree-sitter.wasm",
  ],
  [
    "node_modules/tree-sitter-wasms/out/tree-sitter-c.wasm",
    "tree-sitter-c.wasm",
  ],
  [
    "node_modules/tree-sitter-wasms/out/tree-sitter-cpp.wasm",
    "tree-sitter-cpp.wasm",
  ],
  [
    "node_modules/tree-sitter-wasms/out/tree-sitter-java.wasm",
    "tree-sitter-java.wasm",
  ],
];

for (const [source, filename] of assets) {
  await copyFile(
    path.join(root, source),
    path.join(destination, filename)
  );

  console.log(
    `Parser asset ready: ${filename}`
  );
}
