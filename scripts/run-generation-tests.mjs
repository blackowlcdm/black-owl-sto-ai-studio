import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

async function collectTests(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) return collectTests(path);
    return entry.isFile() && entry.name.endsWith(".test.ts") ? [path] : [];
  }));
  return files.flat();
}

const testFiles = (await collectTests(resolve(process.cwd(), "tests"))).sort();
if (testFiles.length === 0) {
  throw new Error("No TypeScript test files were found under tests/.");
}

for (const testFile of testFiles) {
  await import(pathToFileURL(testFile).href);
}
