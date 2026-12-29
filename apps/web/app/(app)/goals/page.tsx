import { Suspense } from "react";
import { GoalsPage } from "@/components/goals/goals-page";

export default function Goals() {
  return (
    <Suspense fallback={null}>
      <GoalsPage />
    </Suspense>
  );
}
