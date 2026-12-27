import { once } from "node:events";
import { createHandler, rpcError } from "./server.mjs";

// Decode only complete byte ranges, including when a UTF-8 character spans chunks.
async function* frames(input) {
  let buffer = Buffer.alloc(0);
  let length;
  let headers = false;
  for await (const chunk of input) {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length) {
      if (length !== undefined && !headers) {
        if (buffer.length < length) break;
        yield { body: buffer.toString("utf8", 0, length), framed: true };
        buffer = buffer.subarray(length);
        length = undefined;
        continue;
      }
      const end = buffer.indexOf(10);
      if (end < 0) break;
      const line = buffer.toString("utf8", 0, end).trim();
      buffer = buffer.subarray(end + 1);
      const match = /^Content-Length:\s*(\d+)$/i.exec(line);
      if (headers) {
        if (!line) headers = false;
      } else if (match && Number.isSafeInteger(Number(match[1]))) {
        length = Number(match[1]);
        headers = true;
      } else if (line) {
        yield { body: line, framed: false };
      }
    }
  }
  if (length !== undefined) yield { body: "", framed: true };
  else if (buffer.toString().trim()) yield { body: buffer.toString(), framed: false };
}

export async function serve(input = process.stdin, output = process.stdout, handle = createHandler()) {
  for await (const { body, framed } of frames(input)) {
    let request;
    try {
      request = JSON.parse(body);
    } catch {
      request = undefined;
    }
    const reply = request === undefined ? rpcError(null, -32700, "Parse error") : await handle(request);
    if (!reply) continue;
    const json = JSON.stringify(reply);
    const message = framed ? "Content-Length: " + Buffer.byteLength(json) + "\r\n\r\n" + json : json + "\n";
    if (!output.write(message)) await once(output, "drain");
  }
}
