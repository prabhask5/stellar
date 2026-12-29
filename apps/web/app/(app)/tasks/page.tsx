import { Suspense } from "react";
import { TasksPage } from "@/components/tasks/tasks-page";

export default function Tasks() {
  // useSearchParams needs a Suspense boundary for the page to stay statically rendered.
  return (
    <Suspense fallback={null}>
      <TasksPage />
    </Suspense>
  );
}
