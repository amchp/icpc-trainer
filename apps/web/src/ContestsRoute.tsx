import { TrainingContestsPage } from "./TrainingContestsPage.js";
import { contestFilterUrlConfig } from "./trainingFilters.js";
import { useUrlTableFilters } from "./urlTableFilters.js";

export function ContestsRoute(): React.JSX.Element {
  const [filters, onFiltersChange] = useUrlTableFilters(contestFilterUrlConfig);
  return <TrainingContestsPage filters={filters} onFiltersChange={onFiltersChange} />;
}
