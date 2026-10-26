import { ProblemsPage } from "./ProblemsPage.js";
import { problemFilterUrlConfig } from "./trainingFilters.js";
import { useUrlTableFilters } from "./urlTableFilters.js";

export function FindProblemsRoute(): React.JSX.Element {
  const [filters, onFiltersChange] = useUrlTableFilters(problemFilterUrlConfig);
  return <ProblemsPage filters={filters} onFiltersChange={onFiltersChange} />;
}
