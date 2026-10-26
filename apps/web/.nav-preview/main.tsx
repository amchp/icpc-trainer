import { QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";

import "../src/styles.css";
import { i18n } from "../src/i18n/i18n.js";
import { LocaleProvider } from "../src/i18n/LocaleProvider.js";
import { AppHeader } from "../src/AppHeader.js";
import { queryClient } from "./stubs.js";

const params = new URLSearchParams(window.location.search);
const lang = params.get("lang") ?? "en";
await i18n.changeLanguage(lang);

createRoot(document.querySelector("#root")!).render(
  <QueryClientProvider client={queryClient}>
    <LocaleProvider>
      <div className="min-h-screen pb-16 text-zinc-100 lg:pb-0">
        <AppHeader />
        <main className="mx-auto max-w-6xl px-8 py-8 text-zinc-400">Page: {params.get("path") ?? "/find-problems"}</main>
      </div>
    </LocaleProvider>
  </QueryClientProvider>
);
