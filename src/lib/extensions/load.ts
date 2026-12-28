import { posix, win32 } from "node:path";
import { pathToFileURL } from "node:url";
import { registerExtensions } from "./registry";

/** Turns a file path into a URL and leaves a package name as it is. */
export function importTarget(
  name: string,
  windows = process.platform === "win32",
) {
  const isPath = windows ? /^(\.{0,2}[\\/]|[a-z]:[\\/])/i : /^\.{0,2}\//;
  if (!isPath.test(name)) return name;
  const path = (windows ? win32 : posix).resolve(
    /* turbopackIgnore: true */ name,
  );
  return pathToFileURL(path, { windows }).href;
}

/** Imports a package or file path and lets it register its extensions. */
export async function loadExtensions(
  specifier = process.env.RIGOUR_EXTENSIONS_MODULE,
) {
  const name = specifier?.trim();
  if (!name) return;
  const target = importTarget(name);
  // Resolved by Node at run time: the module is not part of the build.
  const loaded = await import(
    /* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ target
  );
  if (typeof loaded.registerCloudExtensions !== "function")
    throw new Error(`${name} does not export registerCloudExtensions().`);
  await loaded.registerCloudExtensions(registerExtensions);
}
