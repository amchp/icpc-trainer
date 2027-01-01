import { ProblemsPage } from "./ProblemsPage.js";
import { problemFilterUrlConfig, problemSortingUrlConfig } from "./trainingFilters.js";
import { useUrlTableFilters } from "./urlTableFilters.js";

export function FindProblemsRoute(): React.JSX.Element {
  const [filters, onFiltersChange] = useUrlTableFilters(problemFilterUrlConfig);
  const [sorting, onSortingChange] = useUrlTableFilters(problemSortingUrlConfig);
  return (
    <ProblemsPage
      filters={filters}
      onFiltersChange={onFiltersChange}
      sorting={sorting}
      onSortingChange={onSortingChange}
    />
  );
}
