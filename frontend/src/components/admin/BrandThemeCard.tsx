"use client";

import { Check, Palette as PaletteIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { Button, Card, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { applyPalette, broadcastPalette, PALETTE, PALETTES, resolvePalette, type PaletteName } from "@/lib/palette";
import type { PlatformSettings } from "@/lib/types";

type Choice = PlatformSettings["brand_palette"];

const NOTES: Record<PaletteName, string> = {
  riso: "Warm poster look: cream paper, teal ink, vermilion.",
  slate: "Clean SaaS look: cool white, ink, indigo.",
  forest: "Calm and fresh: off-white, deep green, lime.",
};

/* Admin -> Email & site: the brand colour variant for the whole website and the Chrome extension.
   Saved as the platform setting brand_palette; the site reads it from the public bootstrap, the extension
   from /api/auth/me. "" = the .env default (NEXT_PUBLIC_PALETTE). */
export function BrandThemeCard() {
  const [saved, setSaved] = useState<Choice | null>(null);
  const [pick, setPick] = useState<Choice>("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.admin
      .settings()
      .then((s) => {
        setSaved(s.brand_palette || "");
        setPick(s.brand_palette || "");
      })
      .catch((e) => setError(e.message));
  }, []);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const next = await api.admin.saveSettings({ brand_palette: pick });
      setSaved(next.brand_palette || "");
      applyPalette(next.brand_palette);
      broadcastPalette(next.brand_palette || "");
      toast(
        `Brand theme: ${PALETTES[resolvePalette(next.brand_palette)].label}. Open tabs switch now, public pages within a minute, the extension next time it opens.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  const options: { id: Choice; name: PaletteName; title: string; note: string }[] = [
    ...(Object.keys(PALETTES) as PaletteName[]).map((n) => ({ id: n as Choice, name: n, title: PALETTES[n].label, note: NOTES[n] })),
    { id: "", name: PALETTE, title: "Site default", note: `From the server's .env (now ${PALETTES[PALETTE].label}).` },
  ];

  return (
    <Card>
      <SectionTitle
        icon={<PaletteIcon className="h-4 w-4" />}
        aside={
          <Button variant="primary" size="sm" onClick={save} loading={saving} disabled={saved === null || pick === saved}>
            <Check className="h-3.5 w-3.5" /> Save
          </Button>
        }
      >
        Brand theme
      </SectionTitle>
      <p className="mb-4 text-sm text-muted">Colours for the whole website and the Chrome extension. The logo, favicon and share images never change, so the brand looks the same on social media.</p>
      <ErrorBox message={error} />
      {saved === null ? (
        <Skeleton className="h-28 !rounded-xl" />
      ) : (
        <div role="radiogroup" aria-label="Brand theme" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {options.map((o) => {
            const c = PALETTES[o.name];
            const on = pick === o.id;
            return (
              <button
                key={o.id || "default"}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setPick(o.id)}
                className={`rounded-[var(--radius-panel)] border p-3 text-left transition ${
                  on ? "border-foreground ring-2 ring-[var(--ring)]" : "border-border hover:border-[var(--border-strong)]"
                }`}
              >
                {/* a tiny screen in that variant: canvas, card, ink line, accent button, chip */}
                <span className="flex h-16 items-end gap-1.5 rounded-[10px] p-2" style={{ background: c.bg }}>
                  <span className="flex h-full flex-1 flex-col justify-between rounded-[6px] p-1.5" style={{ background: "#ffffff" }}>
                    <span className="block h-1.5 w-3/4 rounded-full" style={{ background: c.ink }} />
                    <span className="block h-1.5 w-1/2 rounded-full" style={{ background: c.chip }} />
                    <span className="block h-3 w-10 rounded-[4px]" style={{ background: c.accent }} />
                  </span>
                  <span className="block h-full w-5 rounded-[6px]" style={{ background: c.deep }} />
                </span>
                <span className="mt-2 flex items-center justify-between gap-2">
                  <b className="text-sm">{o.title}</b>
                  {saved === o.id && <span className="text-xs text-muted">Live</span>}
                </span>
                <span className="mt-0.5 block text-xs text-muted">{o.note}</span>
              </button>
            );
          })}
        </div>
      )}
    </Card>
  );
}
