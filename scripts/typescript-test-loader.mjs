import { access, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

async function firstExistingPath(basePath) {
  const candidates = extname(basePath)
    ? [basePath]
    : [`${basePath}.ts`, `${basePath}.tsx`, `${basePath}.mts`, join(basePath, "index.ts")];
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Continue through supported TypeScript module forms.
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  let basePath = null;
  if (specifier.startsWith("@/")) {
    basePath = resolvePath(process.cwd(), "src", specifier.slice(2));
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    if (context.parentURL?.startsWith("file:")) {
      basePath = fileURLToPath(new URL(specifier, context.parentURL));
    }
  }

  if (basePath) {
    const existingPath = await firstExistingPath(basePath);
    if (existingPath) {
      return { url: pathToFileURL(existingPath).href, shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (!url.startsWith("file:") || !/\.tsx?$/.test(fileURLToPath(url))) {
    return nextLoad(url, context);
  }

  const source = await readFile(fileURLToPath(url), "utf8");
  const result = ts.transpileModule(source, {
    fileName: fileURLToPath(url),
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      sourceMap: true,
      inlineSourceMap: true,
    },
  });
  return { format: "module", source: result.outputText, shortCircuit: true };
}
