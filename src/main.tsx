import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/App";
import { PokedexStoreProvider } from "@/lib/local-store";
import "@/styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PokedexStoreProvider>
      <App />
    </PokedexStoreProvider>
  </StrictMode>,
);
