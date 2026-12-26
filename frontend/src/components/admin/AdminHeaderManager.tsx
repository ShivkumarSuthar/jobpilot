"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AlertTriangle, ArrowDown, ArrowUp, Check, ExternalLink, Eye, EyeOff, GripVertical, PanelTop, Plus, Sparkles, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { invalidateHeaderNavCache } from "@/components/PublicHeader";
import { Button, Card, EmptyState, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { showAdminTab } from "@/lib/adminTabs";
import { api } from "@/lib/api";
import type { CmsNavItem, CmsPage, SeoGlobalConfig } from "@/lib/types";
import { swalConfirm } from "@/components/Toast";
import { Select } from "@/components/Select";

const INPUT =
  "focus-ring h-10 w-full rounded-[12px] border border-border bg-surface px-3 text-sm transition placeholder:text-muted focus:border-accent";

const GROUPS: { id: CmsNavItem["menu_group"]; label: string; help: string }[] = [
  { id: "main", label: "Top navigation bar", help: "Links between Tools and Resources in the site header. Keep it to 2 or 3, without Home: the logo goes there." },
  { id: "tools", label: "Tools submenu", help: "Two columns in the Tools menu: resume checks on the left, the rest on the right. The Chrome extension link is the bottom row." },
  { id: "pages_guide", label: "Resources submenu — Learn", help: "Left column of the Resources menu." },
  { id: "pages_legal", label: "Resources submenu — Company", help: "Right column of the Resources menu. Legal pages are in the footer." },
];

type NavDraft = {
  id?: number;
  menu_group: CmsNavItem["menu_group"];
  label: string;
  subtitle: string;
  targetMode: "page" | "url";
  page_id: string;
  external_url: string;
  sort_order: number;
  visible: boolean;
  open_in_new_tab: boolean;
};

export function AdminHeaderManager() {
  const [items, setItems] = useState<CmsNavItem[] | null>(null);
  const [pages, setPages] = useState<CmsPage[]>([]);
  const [seo, setSeo] = useState<SeoGlobalConfig | null>(null);
  const [brandName, setBrandName] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [savingBrand, setSavingBrand] = useState(false);
  const [editing, setEditing] = useState<NavDraft | null>(null);
  const [savingItem, setSavingItem] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    setError(null);
    try {
      const [navRes, pageRes, globalRes] = await Promise.all([
        api.admin.cmsNav(),
        api.admin.cmsPages(),
        api.admin.seoGlobal(),
      ]);
      setItems(navRes.items);
      setPages(pageRes.pages);
      setSeo(globalRes);
      setBrandName(globalRes.brand_name);
      setLogoUrl(globalRes.org_logo_url || "/icon-512.png");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load header configuration");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useAdminRefresh(load);

  async function saveBrand() {
    if (!brandName.trim()) {
      toast("Website / Brand name is required", "error");
      return;
    }
    setSavingBrand(true);
    try {
      const updated = await api.admin.saveSeoGlobal({
        brand_name: brandName.trim(),
        org_logo_url: logoUrl.trim(),
      });
      setSeo(updated);
      invalidateHeaderNavCache();
      toast("Header brand settings saved");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed", "error");
    } finally {
      setSavingBrand(false);
    }
  }

  function startNew(group: CmsNavItem["menu_group"]) {
    const groupItems = (items ?? []).filter((i) => i.menu_group === group);
    const maxOrder = groupItems.reduce((m, i) => Math.max(m, i.sort_order), 0);
    setEditing({
      menu_group: group,
      label: "",
      subtitle: "",
      targetMode: "page",
      page_id: pages.find((p) => p.status === "published")?.id.toString() ?? "",
      external_url: "",
      sort_order: maxOrder + 1,
      visible: true,
      open_in_new_tab: false,
    });
  }

  function startEdit(item: CmsNavItem) {
    setEditing({
      id: item.id,
      menu_group: item.menu_group,
      label: item.label,
      subtitle: item.subtitle,
      targetMode: item.page_id ? "page" : "url",
      page_id: item.page_id ? String(item.page_id) : "",
      external_url: item.external_url || "",
      sort_order: item.sort_order,
      visible: item.visible,
      open_in_new_tab: item.open_in_new_tab,
    });
  }

  async function submitEdit() {
    if (!editing) return;
    setSavingItem(true);
    try {
      const payload = {
        menu_group: editing.menu_group,
        label: editing.label.trim(),
        subtitle: editing.subtitle.trim(),
        page_id: editing.targetMode === "page" && editing.page_id ? Number(editing.page_id) : null,
        external_url: editing.targetMode === "url" ? editing.external_url.trim() : "",
        sort_order: editing.sort_order,
        visible: editing.visible,
        open_in_new_tab: editing.open_in_new_tab,
      };
      if (editing.id) {
        await api.admin.updateCmsNav(editing.id, payload);
        toast("Navigation item updated");
      } else {
        await api.admin.createCmsNav(payload);
        toast("Navigation item added");
      }
      setEditing(null);
      invalidateHeaderNavCache();
      await load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed to save item", "error");
    } finally {
      setSavingItem(false);
    }
  }

  async function toggleVisible(item: CmsNavItem) {
    try {
      await api.admin.updateCmsNav(item.id, {
        ...item,
        visible: !item.visible,
      });
      invalidateHeaderNavCache();
      await load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Update failed", "error");
    }
  }

  /** Optimistically apply a reordered group list and persist changed sort_order values. */
  async function persistGroupOrder(group: CmsNavItem["menu_group"], reordered: CmsNavItem[]) {
    const withNewOrder = reordered.map((it, i) => ({ ...it, sort_order: i + 1 }));
    const orderById = new Map(withNewOrder.map((it) => [it.id, it.sort_order]));
    const changed = withNewOrder.filter((it, i) => reordered[i].sort_order !== it.sort_order);
    if (changed.length === 0) return;

    // Update UI immediately so rows never snap back while saving
    setItems((prev) => {
      if (!prev) return prev;
      const others = prev.filter((it) => it.menu_group !== group);
      const next = [...others, ...prev.filter((it) => it.menu_group === group).map((it) => ({ ...it, sort_order: orderById.get(it.id) ?? it.sort_order }))];
      next.sort((a, b) => a.menu_group.localeCompare(b.menu_group) || a.sort_order - b.sort_order || a.id - b.id);
      return next;
    });

    try {
      await Promise.all(changed.map((it) => api.admin.updateCmsNav(it.id, it)));
      invalidateHeaderNavCache();
      toast("Order updated");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Reorder failed", "error");
      await load();
    }
  }

  async function swapOrder(groupItems: CmsNavItem[], idx: number, dir: -1 | 1) {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= groupItems.length) return;
    await persistGroupOrder(groupItems[0].menu_group, arrayMove(groupItems, idx, nextIdx));
  }

  async function removeItem(item: CmsNavItem) {
    const ok = await swalConfirm({
      title: `Remove "${item.label}" from header?`,
      text: "Removing a menu link does not delete the assigned page or exclude it from the sitemap.",
      confirmText: "Remove link",
      icon: "warning",
    });
    if (!ok) return;
    try {
      await api.admin.deleteCmsNav(item.id);
      toast("Navigation link removed");
      invalidateHeaderNavCache();
      await load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Delete failed", "error");
    }
  }

  return (
    <div className="space-y-[14px]">
      <ErrorBox message={error} />

      {editing && (
        <Card>
          <SectionTitle
            icon={<PanelTop className="h-4 w-4" />}
            aside={
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>Cancel</Button>
                <Button variant="primary" size="sm" onClick={submitEdit} loading={savingItem}>
                  <Check className="h-3.5 w-3.5" /> {editing.id ? "Save changes" : "Add item"}
                </Button>
              </div>
            }
          >
            {editing.id ? `Edit navigation item: ${editing.label}` : "Add navigation item"}
          </SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            <label className="block space-y-1.5">
              <span className="block text-sm font-medium">Label</span>
              <input
                className={INPUT}
                value={editing.label}
                maxLength={60}
                placeholder="e.g. Resume builder"
                onChange={(e) => setEditing({ ...editing, label: e.target.value })}
              />
            </label>
            <label className="block space-y-1.5">
              <span className="block text-sm font-medium">Menu group / submenu</span>
              <Select
                className={INPUT}
                value={editing.menu_group}
                onChange={(e) => setEditing({ ...editing, menu_group: e.target.value as CmsNavItem["menu_group"] })}
              >
                {GROUPS.map((g) => (
                  <option key={g.id} value={g.id}>{g.label}</option>
                ))}
              </Select>
            </label>
            <label className="block space-y-1.5">
              <span className="block text-sm font-medium">Link destination</span>
              <Select
                className={INPUT}
                value={editing.targetMode}
                onChange={(e) => setEditing({ ...editing, targetMode: e.target.value as "page" | "url" })}
              >
                <option value="page">Assigned CMS page (follows slug changes automatically)</option>
                <option value="url">Custom anchor / external URL</option>
              </Select>
            </label>
            {editing.targetMode === "page" ? (
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Assigned page</span>
                <Select
                  className={INPUT}
                  value={editing.page_id}
                  onChange={(e) => setEditing({ ...editing, page_id: e.target.value })}
                >
                  <option value="">Select a page…</option>
                  {pages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({p.slug}) — {p.status}
                    </option>
                  ))}
                </Select>
              </label>
            ) : (
              <label className="block space-y-1.5">
                <span className="block text-sm font-medium">Target URL</span>
                <input
                  className={INPUT}
                  value={editing.external_url}
                  placeholder="/#features or https://..."
                  onChange={(e) => setEditing({ ...editing, external_url: e.target.value })}
                />
              </label>
            )}
            <label className="block space-y-1.5 col-span-full">
              <span className="block text-sm font-medium">Dropdown subtitle (optional)</span>
              <input
                className={INPUT}
                value={editing.subtitle}
                maxLength={120}
                placeholder="Shown under the item title inside dropdown menus"
                onChange={(e) => setEditing({ ...editing, subtitle: e.target.value })}
              />
            </label>
            <div className="flex flex-wrap items-center gap-6 col-span-full">
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editing.visible}
                  onChange={(e) => setEditing({ ...editing, visible: e.target.checked })}
                />
                Visible in header
              </label>
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editing.open_in_new_tab}
                  onChange={(e) => setEditing({ ...editing, open_in_new_tab: e.target.checked })}
                />
                Open in new tab
              </label>
            </div>
          </div>
        </Card>
      )}

      <Card>
        <SectionTitle
          icon={<PanelTop className="h-4 w-4" />}
          aside={
            <Button variant="ghost" size="sm" onClick={() => showAdminTab("cms", "pages")}>
              Manage Pages →
            </Button>
          }
        >
          Top navigation links
        </SectionTitle>
        <p className="-mt-2 mb-5 text-sm text-muted">
          Header navigation stays decoupled from Pages Management: hiding or removing a menu item never deletes a page
          or removes it from the sitemap, and assigned page links automatically follow slug updates.
        </p>

        {!items ? (
          <Skeleton className="h-52 !rounded-xl" />
        ) : items.length === 0 ? (
          <EmptyState title="No navigation items">Add a header item to get started.</EmptyState>
        ) : (
          <div className="space-y-3">
            {GROUPS.map((g) => {
              const groupItems = items.filter((i) => i.menu_group === g.id);
              return (
                <div key={g.id} className="rounded-[16px] bg-[var(--panel)] p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[15px] font-semibold">{g.label}</h3>
                      <p className="text-xs text-muted">{g.help} Drag items using the grip handle to reorder.</p>
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => startNew(g.id)}>
                      <Plus className="h-3.5 w-3.5" /> Add item
                    </Button>
                  </div>
                  {groupItems.length === 0 ? (
                    <p className="text-xs text-muted">No items in this group.</p>
                  ) : (
                    <SortableNavGroup
                      groupId={g.id}
                      groupItems={groupItems}
                      onReorder={(reordered) => persistGroupOrder(g.id, reordered)}
                      onSwap={(idx, dir) => swapOrder(groupItems, idx, dir)}
                      onToggleVisible={toggleVisible}
                      onEdit={startEdit}
                      onRemove={removeItem}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle
          icon={<Sparkles className="h-4 w-4" />}
          aside={
            <Button variant="primary" size="sm" onClick={saveBrand} loading={savingBrand} disabled={!seo}>
              <Check className="h-3.5 w-3.5" /> Save brand
            </Button>
          }
        >
          Logo &amp; brand
        </SectionTitle>
        {!seo ? (
          <Skeleton className="h-20 !rounded-xl" />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            <label className="block space-y-1.5">
              <span className="block text-sm font-medium">Brand / Website Name</span>
              <input className={INPUT} value={brandName} onChange={(e) => setBrandName(e.target.value)} maxLength={80} />
              <span className="block text-xs text-muted">Shown in the header logo, footer, and metadata fallbacks.</span>
            </label>
            <label className="block space-y-1.5">
              <span className="block text-sm font-medium">Logo Asset URL</span>
              <input className={INPUT} value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} placeholder="/icon-512.png" />
              <span className="block text-xs text-muted">Used in Organization structured data; header links always go to /.</span>
            </label>
          </div>
        )}
      </Card>
    </div>
  );
}

/** Sortable container for one menu group using @dnd-kit (supports pointer, touch, and keyboard). */
function SortableNavGroup({
  groupId,
  groupItems,
  onReorder,
  onSwap,
  onToggleVisible,
  onEdit,
  onRemove,
}: {
  groupId: CmsNavItem["menu_group"];
  groupItems: CmsNavItem[];
  onReorder: (reordered: CmsNavItem[]) => void;
  onSwap: (idx: number, dir: -1 | 1) => void;
  onToggleVisible: (item: CmsNavItem) => void;
  onEdit: (item: CmsNavItem) => void;
  onRemove: (item: CmsNavItem) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = groupItems.findIndex((i) => i.id === active.id);
    const newIndex = groupItems.findIndex((i) => i.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    onReorder(arrayMove(groupItems, oldIndex, newIndex));
  }

  return (
    <DndContext id={`nav-dnd-${groupId}`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={groupItems.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <div className="divide-y divide-[var(--line)] overflow-hidden rounded-[12px] bg-[var(--surface)] shadow-[0_0_0_1px_var(--line)]">
          {groupItems.map((item, idx) => (
            <SortableNavRow
              key={item.id}
              item={item}
              idx={idx}
              total={groupItems.length}
              onSwap={onSwap}
              onToggleVisible={onToggleVisible}
              onEdit={onEdit}
              onRemove={onRemove}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}

/** Single draggable navigation row with a grip handle and quick action buttons. */
function SortableNavRow({
  item,
  idx,
  total,
  onSwap,
  onToggleVisible,
  onEdit,
  onRemove,
}: {
  item: CmsNavItem;
  idx: number;
  total: number;
  onSwap: (idx: number, dir: -1 | 1) => void;
  onToggleVisible: (item: CmsNavItem) => void;
  onEdit: (item: CmsNavItem) => void;
  onRemove: (item: CmsNavItem) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${
        isDragging ? "relative z-20 rounded-[12px] bg-[var(--surface)] shadow-lg ring-2 ring-[var(--green)]/35" : ""
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Drag to reorder ${item.label}`}
          title="Drag to reorder"
          className="focus-ring flex h-9 w-7 shrink-0 touch-none cursor-grab items-center justify-center rounded-[10px] text-muted hover:bg-surface-2 hover:text-foreground active:cursor-grabbing sm:h-8"
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-sm font-medium ${item.visible ? "" : "text-muted line-through"}`}>
              {item.label}
            </span>
            <code className="rounded bg-surface-2 px-1.5 py-0.5 text-xs text-muted">
              {item.resolved_href || "unlinked"}
            </code>
            {item.page_id ? (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted">
                Page #{item.page_id}
              </span>
            ) : (
              <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted">
                URL
              </span>
            )}
            {item.open_in_new_tab && <ExternalLink className="h-3 w-3 text-muted" aria-label="New tab" />}
            {item.broken_target && (
              <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning">
                <AlertTriangle className="h-3 w-3" /> Unpublished target
              </span>
            )}
          </div>
          {item.subtitle && <p className="mt-0.5 text-xs text-muted">{item.subtitle}</p>}
        </div>
      </div>
      <div className="flex items-center gap-1 pl-9 sm:shrink-0 sm:pl-0">
        <button
          type="button"
          onClick={() => onSwap(idx, -1)}
          disabled={idx === 0}
          title="Move up"
          className="focus-ring flex h-10 w-10 items-center justify-center rounded-[10px] text-muted hover:bg-surface-2 hover:text-foreground disabled:opacity-30 sm:h-8 sm:w-8"
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onSwap(idx, 1)}
          disabled={idx === total - 1}
          title="Move down"
          className="focus-ring flex h-10 w-10 items-center justify-center rounded-[10px] text-muted hover:bg-surface-2 hover:text-foreground disabled:opacity-30 sm:h-8 sm:w-8"
        >
          <ArrowDown className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onToggleVisible(item)}
          title={item.visible ? "Hide from header" : "Show in header"}
          className="focus-ring flex h-10 w-10 items-center justify-center rounded-[10px] text-muted hover:bg-surface-2 hover:text-foreground sm:h-8 sm:w-8"
        >
          {item.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        </button>
        <Button size="sm" variant="ghost" onClick={() => onEdit(item)}>Edit</Button>
        <button
          type="button"
          onClick={() => onRemove(item)}
          title="Remove link"
          className="focus-ring flex h-10 w-10 items-center justify-center rounded-[10px] text-muted hover:bg-danger-soft hover:text-danger sm:h-8 sm:w-8"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
