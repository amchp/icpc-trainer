import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./components/ui.js";
import { localizedErrorMessage } from "./i18n/localizedMessage.js";
import type { TableLoadingState } from "./TableLoadState.js";

export function TrainingQueryNotice({
  query,
  label,
}: {
  readonly query: TableLoadingState;
  readonly label: string;
}): React.JSX.Element | null {
  const { t } = useTranslation("training");
  if (query.error)
    return (
      <div
        role="alert"
        className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-sm text-red-300"
      >
        <span>
          {label}: {localizedErrorMessage(query.error)}
        </span>
        <Button variant="secondary" onClick={() => void query.refetch()}>
          {t("retry")}
        </Button>
      </div>
    );
  if (!query.isPartial || !query.isFetching) return null;
  return (
    <p
      role="status"
      className="mb-3 flex items-center gap-2 text-xs text-zinc-400"
    >
      <Loader2
        className="size-3.5 animate-spin text-blue-300"
        aria-hidden="true"
      />
      {t("loadingSource", { source: label })}
    </p>
  );
}
