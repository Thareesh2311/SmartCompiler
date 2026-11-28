
import {
  mkdirSync,
  copyFileSync,
  existsSync,
} from "node:fs";

import { resolve } from "node:path";

const source = resolve(
  "node_modules/browsercc/dist"
);

const destination = resolve(
  "public/compiler"
);

const requiredFiles = [
  "index.js",
  "clang.js",
  "clang.wasm",
  "lld.js",
  "lld.wasm",
  "sysroot.tar",
];

mkdirSync(destination, {
  recursive: true,
});

for (const file of requiredFiles) {
  const from = resolve(source, file);
  const to = resolve(destination, file);

  if (!existsSync(from)) {
    throw new Error(
      `Compiler asset missing: ${file}`
    );
  }

  copyFileSync(from, to);

  console.log(`Copied: ${file}`);
}

// Preserve the package license.
const license = resolve(
  "node_modules/browsercc/LICENSE"
);

if (existsSync(license)) {
  copyFileSync(
    license,
    resolve(destination, "LICENSE")
  );
}

console.log(
  "C/C++ compiler assets are ready."
);
