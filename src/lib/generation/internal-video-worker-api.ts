import { timingSafeEqual } from "node:crypto";

type Lane = "submit" | "poll";

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function authorized(request: Request, token: string | undefined) {
  if (!token || token.length < 32) return false;
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return false;
  const presented = authorization.slice(7);
  const expectedBytes = Buffer.from(token);
  const presentedBytes = Buffer.from(presented);
  return expectedBytes.length === presentedBytes.length && timingSafeEqual(expectedBytes, presentedBytes);
}

export function createInternalVideoWorkerHandler(options: {
  token(): string | undefined;
  run(lane: Lane): Promise<string>;
}) {
  return async function POST(request: Request) {
    if (!authorized(request, options.token())) return json({ error: "Worker authorization is required." }, 401);
    const contentLengthHeader = request.headers.get("content-length");
    const contentLength = contentLengthHeader === null ? null : Number(contentLengthHeader);
    if (contentLength !== null && Number.isFinite(contentLength) && contentLength > 4096) {
      return json({ error: "Worker request is too large." }, 413);
    }
    let payload: unknown;
    try {
      const reader = request.body?.getReader();
      if (!reader) return json({ error: "Worker request must be valid JSON." }, 400);
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 4096) {
          await reader.cancel();
          return json({ error: "Worker request is too large." }, 413);
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      payload = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return json({ error: "Worker request must be valid JSON." }, 400);
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return json({ error: "Worker request is invalid." }, 400);
    const lane = (payload as Record<string, unknown>).lane;
    if (lane !== "submit" && lane !== "poll") return json({ error: "Select the submit or poll worker lane." }, 400);
    try {
      return json({ result: await options.run(lane) });
    } catch {
      return json({ error: "Video worker tick failed." }, 503);
    }
  };
}
