import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { registerExtensions } from "./registry";

/** Imports a package or file path and lets it register its extensions. */
export async function loadExtensions(
  specifier = process.env.RIGOUR_EXTENSIONS_MODULE,
) {
  const name = specifier?.trim();
  if (!name) return;
  const target = /^\.{0,2}\//.test(name)
    ? pathToFileURL(resolve(/* turbopackIgnore: true */ name)).href
    : name;
  // Resolved by Node at run time: the module is not part of the build.
  const loaded = await import(
    /* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ target
  );
  if (typeof loaded.registerCloudExtensions !== "function")
    throw new Error(`${name} does not export registerCloudExtensions().`);
  await loaded.registerCloudExtensions(registerExtensions);
}
