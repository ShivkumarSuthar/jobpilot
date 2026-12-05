import { RouteAwareAppSkeleton } from "@/components/PageSkeletons";

// Shown inside the app frame (header & sidebar stay pinned) while the destination route loads.
export default function AppLoading() {
  return <RouteAwareAppSkeleton />;
}
