import { AppPageSkeleton } from "@/components/PageSkeletons";

// Shown inside the app frame (sidebar stays) the moment a page link is clicked, until the page is ready.
export default function AppLoading() {
  return <AppPageSkeleton />;
}
