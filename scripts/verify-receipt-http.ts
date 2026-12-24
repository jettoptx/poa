/**
 * Tiny HTTP handler for one-receipt verification.
 *
 *   npx ts-node scripts/verify-receipt-http.ts
 *
 * POST /verify   body = receipt JSON
 * GET  /health
 *
 * Binds 127.0.0.1 by default. Read-only. No keys. No payments.
 * RPC comes from POA_RPC_URL, never from the buyer request.
 */

import * as http from "http";
import { verifyReceipt } from "../sdk/verify-receipt";

const HOST = process.env.POA_VERIFY_HOST ?? "127.0.0.1";
const PORT = Number(process.env.POA_VERIFY_PORT ?? "8787");
const MAX_BODY_BYTES = 64 * 1024;

function send(
  res: http.ServerResponse,
  status: number,
  body: unknown
): void {
  const payload = `${JSON.stringify(body)}\n`;
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function createVerifyServer(): http.Server {
  return http.createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/health") {
        send(res, 200, { ok: true, service: "poa-receipt-verify" });
        return;
      }
      if (req.method === "POST" && req.url === "/verify") {
        const raw = await readBody(req);
        const parsed = raw.trim() === "" ? {} : JSON.parse(raw);
        const result = await verifyReceipt(parsed, {
          rpcUrl: process.env.POA_RPC_URL,
        });
        send(res, result.pass ? 200 : 422, result);
        return;
      }
      send(res, 404, { error: "not found" });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      send(res, 400, { error: message });
    }
  });
}

if (require.main === module) {
  const server = createVerifyServer();
  server.listen(PORT, HOST, () => {
    process.stderr.write(`poa receipt verify listening on http://${HOST}:${PORT}\n`);
  });
}
