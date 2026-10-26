import { QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";

import "../src/styles.css";
import { i18n } from "../src/i18n/i18n.js";
import { LocaleProvider } from "../src/i18n/LocaleProvider.js";
import { ProblemsPage } from "../src/ProblemsPage.js";
import { TrainingContestsPage } from "../src/TrainingContestsPage.js";
import { queryClient } from "./stubs.js";

const params = new URLSearchParams(window.location.search);
await i18n.changeLanguage(params.get("lang") ?? "en");
const page = params.get("page") ?? "problems";

createRoot(document.querySelector("#root")!).render(
  <QueryClientProvider client={queryClient}>
    <LocaleProvider>
      <div className="min-h-screen text-zinc-100">
        {page === "contests" ? <TrainingContestsPage /> : <ProblemsPage />}
      </div>
    </LocaleProvider>
  </QueryClientProvider>
);
