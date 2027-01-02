/** The tabs' addresses, so the page is ready-made like the others: without this every click on Settings waited for the
 *  server to draw a page that is the same for everybody. */
export function generateStaticParams() {
  return [{ tab: [] }, { tab: ["profile"] }, { tab: ["apply"] }, { tab: ["search"] }];
}

export default function SettingsTabLayout({ children }: { children: React.ReactNode }) {
  return children;
}
