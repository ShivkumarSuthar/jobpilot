import { buildBreadcrumbJsonLd, serializeJsonLd } from "@/lib/seo";

export function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}

export function BreadcrumbJsonLd({
  items,
  baseUrl,
}: {
  items: { name: string; path: string }[];
  baseUrl?: string;
}) {
  return <JsonLd data={buildBreadcrumbJsonLd(items, baseUrl)} />;
}
