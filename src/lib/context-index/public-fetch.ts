import { lookup } from "node:dns";
import { get } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { maxDocumentBytes } from "./adapters";

const reserved = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const)
  reserved.addSubnet(network, prefix, "ipv4");
reserved.addSubnet("2001::", 32, "ipv6");
reserved.addSubnet("2002::", 16, "ipv6");
const globalUnicast = new BlockList();
globalUnicast.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(address: string) {
  const family = isIP(address);
  if (family === 4) return !reserved.check(address, "ipv4");
  return (
    family === 6 &&
    globalUnicast.check(address, "ipv6") &&
    !reserved.check(address, "ipv6")
  );
}

const blocked = () => new Error("That URL does not point to a public address.");

// Checked at connection time, so DNS cannot change between check and use.
const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "");
    if (!addresses.every(({ address }) => isPublicAddress(address)))
      return callback(blocked(), "");
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0].address, addresses[0].family);
  });
};

/** GET for user-supplied URLs: HTTPS to public addresses only, size-limited. */
export async function publicFetch(
  input: string | URL | Request,
  redirects = 3,
): Promise<Response> {
  const url = new URL(String(input));
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (url.protocol !== "https:" || (isIP(host) && !isPublicAddress(host)))
    throw blocked();
  return new Promise((resolve, reject) => {
    get(
      url,
      { lookup: publicLookup, signal: AbortSignal.timeout(10_000) },
      (response) => {
        const status = response.statusCode ?? 502;
        const { location } = response.headers;
        if (status >= 300 && status < 400 && location && redirects > 0) {
          response.destroy();
          const next = URL.parse(location, url);
          if (next) resolve(publicFetch(next, redirects - 1));
          else reject(new Error("Invalid redirect."));
          return;
        }
        if (status < 200 || status >= 300) {
          response.destroy();
          reject(new Error(`Request failed (${status}).`));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxDocumentBytes)
            response.destroy(new Error("Document is larger than 1 MB."));
          else chunks.push(chunk);
        });
        response.on("error", reject);
        response.on("end", () =>
          resolve(
            new Response(Buffer.concat(chunks), {
              headers: {
                "content-type": response.headers["content-type"] ?? "",
              },
            }),
          ),
        );
      },
    ).on("error", reject);
  });
}
