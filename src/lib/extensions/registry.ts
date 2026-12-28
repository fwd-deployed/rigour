import { defaultExtensions } from "./defaults";
import type { Extensions } from "./types";

export type * from "./types";

// Next.js bundles instrumentation and routes separately, so module state would
// not be shared between them.
const key = Symbol.for("rigour.extensions");
const store = globalThis as { [key]?: Partial<Extensions> };

export function getExtensions(): Extensions {
  return { ...defaultExtensions, ...store[key] };
}

/** Replaces the given extensions and keeps the others. */
export function registerExtensions(extensions: Partial<Extensions>) {
  store[key] = { ...store[key], ...extensions };
}

export function resetExtensions() {
  delete store[key];
}
