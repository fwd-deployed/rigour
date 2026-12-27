import { createRoot } from "react-dom/client";
import { App } from "./app";
import { bridge, type Invoke } from "./bridge";

const { core } = (
  window as unknown as { __TAURI__: { core: { invoke: Invoke } } }
).__TAURI__;

createRoot(document.getElementById("root")!).render(
  <App api={bridge(core.invoke)} />,
);
