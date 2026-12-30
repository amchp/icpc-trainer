import { createContext, lazy, Suspense, useContext } from "react";

export const PrivateTagOptions = createContext<readonly string[]>([]);
const PrivateTagPicker = lazy(() => import("./PrivateTagPicker.js"));

export function PrivateTagField(props: {
  selected: string[];
  onChange: (tags: string[]) => void;
}) {
  const tags = useContext(PrivateTagOptions);
  return (
    <Suspense fallback={null}>
      <PrivateTagPicker {...props} tags={tags} />
    </Suspense>
  );
}
