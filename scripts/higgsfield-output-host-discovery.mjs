// Discovers which hostname(s) Higgsfield serves generated files from, so the
// exact allowlist (HIGGSFIELD_VIDEO_OUTPUT_HOSTS) can be set from evidence.
//
// Run it yourself:  node scripts/higgsfield-output-host-discovery.mjs
// It asks for the key with hidden input, shows the free cost estimate, asks for
// confirmation, submits ONE cheap SOUL V2 image, and prints only hostnames.
// It never prints the key, the full output URL, or the request body response.
// Afterwards it deletes the request's stored files on Higgsfield.

import { stdin, stdout } from "node:process";

const API = "https://api.higgsfield.ai";
const MODEL_PATH = "higgsfield-ai/soul/v2/standard";
const BODY = { prompt: "A plain matte grey ceramic cup on a white table, soft daylight" };
const TERMINAL = new Set(["completed", "failed", "nsfw", "canceled"]);

function readHidden(question) {
  return new Promise((resolve) => {
    stdout.write(question);
    let value = "";
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off("data", onData);
          stdout.write("\n");
          resolve(cleanSecret(value));
          return;
        }
        if (char === "\u0003") process.exit(130);
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else value += char;
      }
    };
    stdin.on("data", onData);
  });
}

// Terminal pastes can carry bracketed-paste markers (ESC[200~ ... ESC[201~),
// zero-width characters, non-breaking spaces, or quotes. Strip them so the
// key sent to Higgsfield is exactly what was copied.
let strippedCharacters = 0;
function cleanSecret(raw) {
  const cleaned = raw
    .replace(/\u001b\[20[01]~/g, "")
    .replace(/[\u0000-\u001f\u007f\u00a0\u200b-\u200d\u2060\ufeff"'`\s]/g, "");
  strippedCharacters = raw.length - cleaned.length;
  return cleaned;
}

function readLine(question) {
  return new Promise((resolve) => {
    stdout.write(question);
    stdin.resume();
    stdin.setEncoding("utf8");
    stdin.once("data", (chunk) => {
      stdin.pause();
      resolve(String(chunk).trim());
    });
  });
}

// Returns every URL in the response together with its JSON path (e.g. video.url).
function collectUrls(value, found = [], path = "") {
  if (typeof value === "string" && /^https?:\/\//i.test(value)) found.push({ path, url: value });
  else if (Array.isArray(value)) value.forEach((item, index) => collectUrls(item, found, `${path}[${index}]`));
  else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) collectUrls(item, found, path ? `${path}.${key}` : key);
  }
  return found;
}

async function call(method, url, credentials, body) {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Key ${credentials}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => null);
  return { status: response.status, json };
}

let credentials = await readHidden("Higgsfield key (KEY_ID:KEY_SECRET, hidden): ");
credentials = credentials.replace(/^HF_CREDENTIALS=/i, "");
if (/your-api-key/i.test(credentials)) {
  console.error("That is the placeholder text from the Console guide, not a real key. Copy your own key ID and secret.");
  process.exit(1);
}
if (!/^[^:\s]+:[^:\s]+$/.test(credentials)) {
  console.error("The key must look like KEY_ID:KEY_SECRET.");
  process.exit(1);
}

const estimate = await call("POST", `${API}/estimate/${MODEL_PATH}`, credentials, BODY);
if (estimate.status !== 200) {
  console.error(`Estimate failed with HTTP ${estimate.status}. Nothing was generated.`);
  if (estimate.status === 401) {
    const [keyId, secret] = credentials.split(":");
    // Lengths only, never the characters, so the key stays private.
    console.error(`Higgsfield rejected the key. Check: key ID has ${keyId.length} characters, secret has ${secret.length} characters${strippedCharacters ? `, ${strippedCharacters} hidden/space characters were removed from the paste` : ""}.`);
    console.error("Make sure both parts come from the same key in https://console.higgsfield.ai and the key is active.");
  }
  process.exit(1);
}
console.log(`Estimated cost for one ${MODEL_PATH} image: ${JSON.stringify(estimate.json)}`);
if ((await readLine("Generate it? Type yes to continue: ")).toLowerCase() !== "yes") {
  console.log("Cancelled. Nothing was generated.");
  process.exit(0);
}

const submit = await call("POST", `${API}/${MODEL_PATH}`, credentials, BODY);
const requestId = submit.json?.request_id;
if (submit.status >= 300 || typeof requestId !== "string") {
  console.error(`Submit failed with HTTP ${submit.status}.`);
  process.exit(1);
}
console.log(`Submitted. Waiting for the result (up to 5 minutes)...`);

let final = null;
for (let attempt = 0; attempt < 100; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 3000));
  const status = await call("GET", `${API}/requests/${requestId}/status`, credentials);
  const state = status.json?.status;
  if (typeof state === "string" && TERMINAL.has(state)) {
    final = status.json;
    break;
  }
}
if (!final) {
  console.error("No final status after 5 minutes. Check the Higgsfield console.");
  process.exit(1);
}

console.log(`Final status: ${final.status}`);
const outputs = collectUrls(final).filter(({ url }) => new URL(url).hostname.toLowerCase() !== "api.higgsfield.ai");
const hosts = [...new Set(outputs.map(({ url }) => new URL(url).hostname.toLowerCase()))];
// Field paths only (no URLs): confirms where the app must read the output from.
console.log(`Output URL field(s): ${outputs.map(({ path }) => path).join(", ") || "none"}`);
console.log(`Top-level response fields: ${Object.keys(final ?? {}).join(", ")}`);
console.log(hosts.length
  ? `Output hostname(s): ${hosts.join(", ")}`
  : "No output URL was returned.");

const removed = await call("DELETE", `${API}/requests/${requestId}`, credentials);
console.log(removed.status === 200
  ? "Stored files for this request were deleted on Higgsfield."
  : `Could not delete the request (HTTP ${removed.status}); files expire on their own.`);
