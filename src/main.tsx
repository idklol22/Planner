import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/doto/400.css";
import "@fontsource/doto/700.css";
import "@fontsource/doto/900.css";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/lora";
import "@fontsource-variable/inter";
import "@fontsource/space-mono/400.css";
import "@fontsource/space-mono/700.css";
import "katex/dist/katex.min.css";
import "./index.css";
import { App } from "./App";
import { installNoPan } from "./lib/noPan";

// WebKit only applies :active styles on touch when some touchstart listener
// exists; without it every press state in the app is dead on an iPhone.
document.addEventListener("touchstart", () => {}, { passive: true });
installNoPan();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
