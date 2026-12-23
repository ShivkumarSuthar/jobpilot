"use client";

import { ExternalLink, Inbox, Plus, Settings2, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { ContactInboxPane } from "@/components/admin/contact/ContactInboxPane";
import { ContactSettingsPane } from "@/components/admin/contact/ContactSettingsPane";
import { TeamDirectoryPane } from "@/components/admin/contact/TeamDirectoryPane";
import {
  cleanTeamMembers,
  DEFAULT_FORM_TITLE,
  DEFAULT_TOPICS,
  normalizeSettings,
  slugifyTopicId,
} from "@/components/admin/contact/shared";
import { Button, ErrorBox, Skeleton, Tabs } from "@/components/ui";
import { adminHref } from "@/lib/adminTabs";
import { api } from "@/lib/api";
import type {
  ContactMessage,
  ContactMessageStatus,
  EmailStatus,
  PlatformSettings,
  TeamMember,
} from "@/lib/types";

type SectionTab = "inbox" | "contact" | "team";

export function AdminContactManager({ mode = "all" }: { mode?: "all" | "inbox" | "cms" }) {
  const toast = useToast();
  const [savedSettings, setSavedSettings] = useState<PlatformSettings | null>(null);
  const [draftSettings, setDraftSettings] = useState<PlatformSettings | null>(null);
  const [emailStatus, setEmailStatus] = useState<EmailStatus | null>(null);
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [counts, setCounts] = useState<Record<ContactMessageStatus | "all", number>>({
    new: 0,
    replied: 0,
    archived: 0,
    all: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadingInbox, setLoadingInbox] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingTeam, setSavingTeam] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<SectionTab>(mode === "cms" ? "contact" : "inbox");
  const [addMemberSignal, setAddMemberSignal] = useState(0);
  const [teamEditing, setTeamEditing] = useState(false);

  useEffect(() => {
    if (mode === "inbox") setSection("inbox");
    else if (mode === "cms") setSection((prev) => (prev === "inbox" ? "contact" : prev));
  }, [mode]);

  const loadInbox = useCallback(async () => {
    setLoadingInbox(true);
    try {
      const res = await api.admin.contactMessages("");
      setMessages(res.items);
      setCounts(res.counts);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load contact inbox");
    } finally {
      setLoadingInbox(false);
    }
  }, []);

  useEffect(() => {
    Promise.all([
      api.admin.settings(),
      api.admin.emailStatus().catch(() => null),
      api.admin.contactMessages(""),
    ])
      .then(([s, es, inbox]) => {
        const normalized = normalizeSettings(s);
        setSavedSettings(normalized);
        setDraftSettings(normalized);
        setEmailStatus(es);
        setMessages(inbox.items);
        setCounts(inbox.counts);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load contact settings"))
      .finally(() => setLoading(false));
  }, []);

  useAdminRefresh(() => loadInbox());

  const patchDraft = useCallback(<K extends keyof PlatformSettings>(key: K, value: PlatformSettings[K]) => {
    setDraftSettings((prev) => (prev ? { ...prev, [key]: value } : prev));
  }, []);

  const saveContactSettings = useCallback(async () => {
    if (!draftSettings) return;
    setSavingSettings(true);
    setError(null);
    try {
      const cleanedTopics = (draftSettings.contact_topics || [])
        .map((t) => ({ id: slugifyTopicId(t.id) || slugifyTopicId(t.label), label: t.label.trim() }))
        .filter((t) => t.id && t.label);
      const saved = await api.admin.saveSettings({
        operator_name: draftSettings.operator_name,
        contact_email: draftSettings.contact_email,
        operator_phone: draftSettings.operator_phone,
        operator_address: draftSettings.operator_address,
        support_reply_to: draftSettings.support_reply_to,
        contact_whatsapp: draftSettings.contact_whatsapp || "",
        contact_hours: draftSettings.contact_hours || "",
        contact_response_time: draftSettings.contact_response_time || "",
        contact_intro: draftSettings.contact_intro || "",
        contact_form_enabled: draftSettings.contact_form_enabled ?? true,
        contact_form_title: draftSettings.contact_form_title || DEFAULT_FORM_TITLE,
        contact_topics: cleanedTopics,
        team_members: cleanTeamMembers(savedSettings?.team_members || []),
      });
      const normalized = normalizeSettings(saved);
      setSavedSettings(normalized);
      setDraftSettings(normalized);
      toast("Contact & form settings saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save contact settings");
    } finally {
      setSavingSettings(false);
    }
  }, [draftSettings, savedSettings, toast]);

  const saveTeam = useCallback(
    async (nextTeam: TeamMember[]): Promise<boolean> => {
      if (!savedSettings) return false;
      setSavingTeam(true);
      setError(null);
      try {
        const cleaned = cleanTeamMembers(nextTeam);
        const saved = await api.admin.saveSettings({
          operator_name: savedSettings.operator_name,
          contact_email: savedSettings.contact_email,
          operator_phone: savedSettings.operator_phone,
          operator_address: savedSettings.operator_address,
          support_reply_to: savedSettings.support_reply_to,
          contact_whatsapp: savedSettings.contact_whatsapp || "",
          contact_hours: savedSettings.contact_hours || "",
          contact_response_time: savedSettings.contact_response_time || "",
          contact_intro: savedSettings.contact_intro || "",
          contact_form_enabled: savedSettings.contact_form_enabled ?? true,
          contact_form_title: savedSettings.contact_form_title || DEFAULT_FORM_TITLE,
          contact_topics: savedSettings.contact_topics || DEFAULT_TOPICS,
          team_members: cleaned,
        });
        const normalized = normalizeSettings(saved);
        setSavedSettings(normalized);
        setDraftSettings((prev) => (prev ? { ...prev, team_members: normalized.team_members } : normalized));
        toast("Team directory updated");
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to update team directory");
        return false;
      } finally {
        setSavingTeam(false);
      }
    },
    [savedSettings, toast],
  );

  if (loading || !savedSettings || !draftSettings) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 !rounded-[14px]" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Skeleton className="h-24 !rounded-[14px]" />
          <Skeleton className="h-24 !rounded-[14px]" />
          <Skeleton className="h-24 !rounded-[14px]" />
          <Skeleton className="h-24 !rounded-[14px]" />
        </div>
        <Skeleton className="h-[520px] !rounded-[16px]" />
      </div>
    );
  }

  const topics =
    draftSettings.contact_topics && draftSettings.contact_topics.length > 0
      ? draftSettings.contact_topics
      : DEFAULT_TOPICS;
  const team = savedSettings.team_members || [];
  const generalChannelReady =
    emailStatus?.general?.transport === "brevo" &&
    Boolean(draftSettings.support_reply_to || draftSettings.general_from_email);
  const formEnabled = draftSettings.contact_form_enabled ?? true;
  const formLive = formEnabled && generalChannelReady;
  const forwardAddress = draftSettings.support_reply_to || draftSettings.general_from_email || "";

  return (
    <div className="space-y-4">
      <ErrorBox message={error} />

      {/* Direct mode for Users -> Enquiries (no double wrapper bar or duplicate refresh) */}
      {mode === "inbox" ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${
                formLive
                  ? "bg-success-soft text-success"
                  : !formEnabled
                    ? "bg-surface-2 text-muted"
                    : "bg-warning-soft text-warning"
              }`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
              {formLive ? "Contact form live" : !formEnabled ? "Form paused" : "Needs Brevo setup"}
            </span>
            {!generalChannelReady && (
              <a
                href={adminHref("settings", "email")}
                className="text-[11.5px] font-semibold text-muted underline underline-offset-2 hover:text-foreground"
              >
                Email settings
              </a>
            )}
          </div>
          <a
            href="/contact"
            target="_blank"
            rel="noopener noreferrer"
            className="focus-ring inline-flex min-h-8 items-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 py-1 text-[12px] font-semibold text-foreground hover:bg-surface-2"
          >
            Preview /contact
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-border bg-surface px-4 pt-2 pb-0">
          <div className="min-w-0 flex-1">
            <Tabs<SectionTab>
              value={section}
              onChange={setSection}
              label="Contact and team sections"
              tabs={[
                ...(mode === "all"
                  ? [
                      {
                        id: "inbox" as const,
                        label: "Enquiries Inbox",
                        icon: <Inbox className="h-4 w-4" />,
                        badge:
                          counts.new > 0 ? (
                            <span className="rounded-full bg-accent px-2 py-0.5 text-[10.5px] font-bold text-accent-fg tabular-nums">
                              {counts.new} new
                            </span>
                          ) : (
                            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] font-bold text-muted tabular-nums">
                              {counts.all}
                            </span>
                          ),
                      },
                    ]
                  : []),
                {
                  id: "contact",
                  label: "Contact & Form",
                  icon: <Settings2 className="h-4 w-4" />,
                },
                {
                  id: "team",
                  label: "Team Directory",
                  icon: <Users className="h-4 w-4" />,
                  badge: (
                    <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] font-bold text-muted tabular-nums">
                      {team.length}
                    </span>
                  ),
                },
              ]}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 pb-2.5">
            {section !== "team" && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${
                  formLive
                    ? "bg-success-soft text-success"
                    : !formEnabled
                      ? "bg-surface-2 text-muted"
                      : "bg-warning-soft text-warning"
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
                {formLive ? "Form live" : !formEnabled ? "Form paused" : "Needs Brevo setup"}
              </span>
            )}
            {!generalChannelReady && section !== "team" && (
              <a
                href={adminHref("settings", "email")}
                className="text-[11.5px] font-semibold text-muted underline underline-offset-2 hover:text-foreground"
              >
                Email settings
              </a>
            )}
            <a
              href={section === "team" ? "/about#team" : "/contact"}
              target="_blank"
              rel="noopener noreferrer"
              className="focus-ring inline-flex min-h-9 items-center gap-1.5 rounded-[9px] border border-border bg-surface px-3 py-1.5 text-[12px] font-semibold text-foreground hover:bg-surface-2"
            >
              Preview {section === "team" ? "/about#team" : "/contact"}
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            {section === "team" && !teamEditing && (
              <Button size="sm" variant="primary" onClick={() => setAddMemberSignal((n) => n + 1)}>
                <Plus className="h-3.5 w-3.5" /> Add member
              </Button>
            )}
          </div>
        </div>
      )}

      {section === "inbox" && (
        <ContactInboxPane
          messages={messages}
          counts={counts}
          topics={topics}
          brevoReady={generalChannelReady}
          forwardAddress={forwardAddress}
          loading={loadingInbox}
          onRefresh={loadInbox}
          onMessagesChange={setMessages}
        />
      )}

      {section === "contact" && (
        <ContactSettingsPane
          draft={draftSettings}
          savedSnapshot={savedSettings}
          generalChannelReady={generalChannelReady}
          saving={savingSettings}
          onPatch={patchDraft}
          onDiscard={() => setDraftSettings(savedSettings)}
          onSave={saveContactSettings}
        />
      )}

      {section === "team" && (
        <TeamDirectoryPane
          team={team}
          saving={savingTeam}
          onSaveTeam={saveTeam}
          externalAddSignal={addMemberSignal}
          onEditingChange={setTeamEditing}
        />
      )}
    </div>
  );
}
