"use client";

import CharacterCount from "@tiptap/extension-character-count";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import Youtube from "@tiptap/extension-youtube";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  Code,
  FileCode2,
  Heading2,
  Heading3,
  Heading4,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Undo2,
  Upload,
  Video,
  ClipboardPaste,
} from "lucide-react";
import { marked } from "marked";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/Toast";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";

interface TiptapBlogEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
}

/** Clean junk inline styles, classes & convert stray H1s to H2 when pasting from ChatGPT, Claude, or Docs. */
function cleanPastedHtml(raw: string): string {
  if (typeof DOMParser === "undefined") return raw;
  const doc = new DOMParser().parseFromString(raw, "text/html");
  // Convert pasted H1 -> H2 so Page Title stays the single H1 for SEO
  doc.querySelectorAll("h1").forEach((h1) => {
    const h2 = doc.createElement("h2");
    h2.innerHTML = h1.innerHTML;
    h1.replaceWith(h2);
  });
  // Strip inline styles, classes, ids, and data-* noise from ChatGPT/Claude UIs
  doc.body.querySelectorAll("*").forEach((el) => {
    el.removeAttribute("style");
    el.removeAttribute("class");
    el.removeAttribute("id");
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.startsWith("data-") || attr.name.startsWith("aria-")) {
        el.removeAttribute(attr.name);
      }
    }
  });
  return doc.body.innerHTML;
}

function looksLikeMarkdown(text: string): boolean {
  if (!text) return false;
  return /(^#{1,6}\s+.+$)|(^\s*[-*+]\s+.+$)|(^\s*\d+\.\s+.+$)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)]+\))|(^\|.+\|.+\|$)/m.test(
    text,
  );
}

export function TiptapBlogEditor({ value, onChange, placeholder }: TiptapBlogEditorProps) {
  const [sourceMode, setSourceMode] = useState(false);
  const [showMdModal, setShowMdModal] = useState(false);
  const [mdInput, setMdInput] = useState("");
  const [showImageModal, setShowImageModal] = useState(false);
  const [imgUrl, setImgUrl] = useState("");
  const [imgAlt, setImgAlt] = useState("");
  const [uploadingImg, setUploadingImg] = useState(false);
  const [showVideoModal, setShowVideoModal] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkNofollow, setLinkNofollow] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const lastExternalValue = useRef<string>(value);
  const toast = useToast();

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        link: {
          openOnClick: false,
          autolink: true,
          HTMLAttributes: {
            rel: "noopener noreferrer",
          },
        },
        underline: {},
      }),
      Image.configure({
        HTMLAttributes: {
          loading: "lazy",
        },
      }),
      Youtube.configure({
        controls: true,
        nocookie: true,
        modestBranding: true,
        width: 640,
        height: 360,
      }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Placeholder.configure({
        placeholder:
          placeholder || "Write your article here, or paste Markdown / rich text directly from ChatGPT, Claude, or Gemini...",
      }),
      CharacterCount,
    ],
    content: value || "",
    editorProps: {
      attributes: {
        class: "blog-prose min-h-[420px] px-5 py-4 focus:outline-none",
      },
      transformPastedHTML: cleanPastedHtml,
      handlePaste: (view, event) => {
        const dt = event.clipboardData;
        if (!dt) return false;

        // 1. Direct clipboard image paste -> upload to Postgres media store automatically
        const imgItem = Array.from(dt.items || []).find((i) => i.type.startsWith("image/"));
        if (imgItem) {
          const file = imgItem.getAsFile();
          if (file) {
            event.preventDefault();
            void uploadAndInsertFile(file);
            return true;
          }
        }

        // 2. If plain text looks like Markdown and there is no HTML (e.g. ChatGPT "Copy" button), convert Markdown -> clean HTML!
        const html = dt.getData("text/html");
        const text = dt.getData("text/plain");
        if (!html && text && looksLikeMarkdown(text)) {
          event.preventDefault();
          const parsedHtml = String(marked.parse(text, { async: false, gfm: true, breaks: false }));
          const cleaned = cleanPastedHtml(parsedHtml);
          editor?.chain().focus().insertContent(cleaned).run();
          toast("Markdown converted into clean formatted blocks");
          return true;
        }
        return false;
      },
      handleDrop: (_view, event) => {
        const file = event.dataTransfer?.files?.[0];
        if (file && file.type.startsWith("image/")) {
          event.preventDefault();
          void uploadAndInsertFile(file);
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const html = ed.getHTML();
      lastExternalValue.current = html;
      onChange(html);
    },
  });

  // Sync external updates (e.g. loading another post or clearing editor)
  useEffect(() => {
    if (!editor) return;
    if (value !== lastExternalValue.current) {
      lastExternalValue.current = value;
      editor.commands.setContent(value || "", { emitUpdate: false });
    }
  }, [value, editor]);

  async function uploadAndInsertFile(file: File, altOverride?: string) {
    setUploadingImg(true);
    try {
      const alt = altOverride ?? file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
      const saved = await api.admin.uploadMedia(file, alt);
      if (editor) {
        editor.chain().focus().setImage({ src: saved.url, alt: saved.alt_text || alt }).run();
      }
      toast("Image uploaded and inserted");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Image upload failed", "error");
    } finally {
      setUploadingImg(false);
    }
  }

  function handleImportMarkdown() {
    if (!mdInput.trim() || !editor) return;
    const parsedHtml = cleanPastedHtml(String(marked.parse(mdInput, { async: false, gfm: true, breaks: false })));
    editor.chain().focus().insertContent(parsedHtml).run();
    setMdInput("");
    setShowMdModal(false);
    toast("Markdown pasted into editor");
  }

  function handleInsertImage() {
    if (!imgUrl.trim() || !editor) return;
    if (!imgAlt.trim()) {
      toast("Please add descriptive Alt Text for SEO", "error");
      return;
    }
    editor.chain().focus().setImage({ src: imgUrl.trim(), alt: imgAlt.trim() }).run();
    setImgUrl("");
    setImgAlt("");
    setShowImageModal(false);
  }

  function handleInsertVideo() {
    const raw = videoUrl.trim();
    if (!raw || !editor) return;
    if (/youtube\.com|youtu\.be/i.test(raw)) {
      editor.commands.setYoutubeVideo({ src: raw, width: 640, height: 360 });
    } else if (/^https?:\/\/|^\/api\//i.test(raw)) {
      // Safe HTML5 <video> block for MP4 / WebM or direct embed
      const safe = raw.replace(/"/g, "&quot;");
      editor
        .chain()
        .focus()
        .insertContent(`<p><video controls preload="metadata" src="${safe}" style="width:100%;border-radius:12px;"></video></p>`)
        .run();
    } else {
      toast("Enter a valid YouTube or https:// MP4 video URL", "error");
      return;
    }
    setVideoUrl("");
    setShowVideoModal(false);
  }

  function openLinkModal() {
    if (!editor) return;
    const prev = editor.getAttributes("link").href || "";
    setLinkUrl(prev);
    setLinkNofollow(String(editor.getAttributes("link").rel || "").includes("nofollow"));
    setShowLinkModal(true);
  }

  function applyLink() {
    if (!editor) return;
    const href = linkUrl.trim();
    if (!href) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      setShowLinkModal(false);
      return;
    }
    editor
      .chain()
      .focus()
      .extendMarkRange("link")
      .setLink({
        href,
        target: href.startsWith("http") ? "_blank" : null,
        rel: href.startsWith("http")
          ? linkNofollow
            ? "nofollow noopener noreferrer"
            : "noopener noreferrer"
          : null,
      })
      .run();
    setShowLinkModal(false);
  }

  const words = editor?.storage.characterCount?.words() ?? 0;
  const chars = editor?.storage.characterCount?.characters() ?? 0;
  const readingMin = Math.max(1, Math.ceil(words / 200));

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1 border-b border-border bg-surface-2/40 px-3 py-2">
        <ToolBtn
          label="Undo"
          onClick={() => editor?.chain().focus().undo().run()}
          disabled={!editor?.can().undo() || sourceMode}
        >
          <Undo2 className="h-4 w-4" />
        </ToolBtn>
        <ToolBtn
          label="Redo"
          onClick={() => editor?.chain().focus().redo().run()}
          disabled={!editor?.can().redo() || sourceMode}
        >
          <Redo2 className="h-4 w-4" />
        </ToolBtn>

        <Sep />

        <ToolBtn
          label="Heading 2"
          active={editor?.isActive("heading", { level: 2 })}
          onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
          disabled={sourceMode}
        >
          <Heading2 className="h-4 w-4" />
        </ToolBtn>
        <ToolBtn
          label="Heading 3"
          active={editor?.isActive("heading", { level: 3 })}
          onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
          disabled={sourceMode}
        >
          <Heading3 className="h-4 w-4" />
        </ToolBtn>
        <ToolBtn
          label="Heading 4"
          active={editor?.isActive("heading", { level: 4 })}
          onClick={() => editor?.chain().focus().toggleHeading({ level: 4 }).run()}
          disabled={sourceMode}
        >
          <Heading4 className="h-4 w-4" />
        </ToolBtn>

        <Sep />

        <ToolBtn
          label="Bold"
          active={editor?.isActive("bold")}
          onClick={() => editor?.chain().focus().toggleBold().run()}
          disabled={sourceMode}
        >
          <Bold className="h-4 w-4" />
        </ToolBtn>
        <ToolBtn
          label="Italic"
          active={editor?.isActive("italic")}
          onClick={() => editor?.chain().focus().toggleItalic().run()}
          disabled={sourceMode}
        >
          <Italic className="h-4 w-4" />
        </ToolBtn>
        <ToolBtn
          label="Underline"
          active={editor?.isActive("underline")}
          onClick={() => editor?.chain().focus().toggleUnderline().run()}
          disabled={sourceMode}
        >
          <UnderlineIcon className="h-4 w-4" />
        </ToolBtn>
        <ToolBtn
          label="Strikethrough"
          active={editor?.isActive("strike")}
          onClick={() => editor?.chain().focus().toggleStrike().run()}
          disabled={sourceMode}
        >
          <Strikethrough className="h-4 w-4" />
        </ToolBtn>
        <ToolBtn
          label="Inline Code"
          active={editor?.isActive("code")}
          onClick={() => editor?.chain().focus().toggleCode().run()}
          disabled={sourceMode}
        >
          <Code className="h-4 w-4" />
        </ToolBtn>

        <Sep />

        <ToolBtn
          label="Bullet List"
          active={editor?.isActive("bulletList")}
          onClick={() => editor?.chain().focus().toggleBulletList().run()}
          disabled={sourceMode}
        >
          <List className="h-4 w-4" />
        </ToolBtn>
        <ToolBtn
          label="Numbered List"
          active={editor?.isActive("orderedList")}
          onClick={() => editor?.chain().focus().toggleOrderedList().run()}
          disabled={sourceMode}
        >
          <ListOrdered className="h-4 w-4" />
        </ToolBtn>
        <ToolBtn
          label="Blockquote"
          active={editor?.isActive("blockquote")}
          onClick={() => editor?.chain().focus().toggleBlockquote().run()}
          disabled={sourceMode}
        >
          <Quote className="h-4 w-4" />
        </ToolBtn>
        <ToolBtn
          label="Divider"
          onClick={() => editor?.chain().focus().setHorizontalRule().run()}
          disabled={sourceMode}
        >
          <Minus className="h-4 w-4" />
        </ToolBtn>
        <ToolBtn
          label="Insert 3x3 Table"
          active={editor?.isActive("table")}
          onClick={() => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          disabled={sourceMode}
        >
          <TableIcon className="h-4 w-4" />
        </ToolBtn>

        <Sep />

        <ToolBtn label="Link" active={editor?.isActive("link")} onClick={openLinkModal} disabled={sourceMode}>
          <Link2 className="h-4 w-4" />
        </ToolBtn>
        <ToolBtn label="Insert / Upload Image" onClick={() => setShowImageModal(true)} disabled={sourceMode}>
          <ImagePlus className="h-4 w-4" />
        </ToolBtn>
        <ToolBtn label="Embed YouTube / Video" onClick={() => setShowVideoModal(true)} disabled={sourceMode}>
          <Video className="h-4 w-4" />
        </ToolBtn>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowMdModal(true)}
            disabled={sourceMode}
            className="focus-ring inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition hover:bg-surface-2 disabled:opacity-40"
          >
            <ClipboardPaste className="h-3.5 w-3.5" /> Paste Markdown
          </button>
          <button
            type="button"
            onClick={() => setSourceMode((v) => !v)}
            className={`focus-ring inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition ${
              sourceMode ? "border-accent bg-accent-soft text-accent" : "border-border bg-surface text-muted hover:text-foreground"
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5" /> {sourceMode ? "Visual" : "HTML"}
          </button>
        </div>
      </div>

      {/* Table quick-controls when cursor inside a table */}
      {editor?.isActive("table") && !sourceMode && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-2/25 px-4 py-1.5 text-xs">
          <span className="font-medium text-muted">Table:</span>
          <button type="button" onClick={() => editor.chain().focus().addColumnAfter().run()} className="underline hover:text-foreground">
            + Col
          </button>
          <button type="button" onClick={() => editor.chain().focus().addRowAfter().run()} className="underline hover:text-foreground">
            + Row
          </button>
          <button type="button" onClick={() => editor.chain().focus().deleteColumn().run()} className="underline hover:text-foreground">
            - Col
          </button>
          <button type="button" onClick={() => editor.chain().focus().deleteRow().run()} className="underline hover:text-foreground">
            - Row
          </button>
          <button type="button" onClick={() => editor.chain().focus().deleteTable().run()} className="text-red-600 underline dark:text-red-400">
            Delete table
          </button>
        </div>
      )}

      {/* Inline Dialogs for Link, Image, Video, Markdown Paste */}
      {showMdModal && (
        <div className="border-b border-border bg-surface-2/30 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">
              Paste Markdown from ChatGPT / Claude / Gemini
            </p>
            <button type="button" onClick={() => setShowMdModal(false)} className="text-xs text-muted hover:text-foreground">
              Close
            </button>
          </div>
          <textarea
            className="focus-ring w-full rounded-xl border border-border bg-surface p-3 font-mono text-xs min-h-36"
            placeholder="## Why ATS Resumes Matter in India&#10;Paste your full Markdown article here..."
            value={mdInput}
            onChange={(e) => setMdInput(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setShowMdModal(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onClick={handleImportMarkdown} disabled={!mdInput.trim()}>
              Convert &amp; Insert into Editor
            </Button>
          </div>
        </div>
      )}

      {showImageModal && (
        <div className="border-b border-border bg-surface-2/30 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">
              Insert Image (Upload or External URL)
            </p>
            <button type="button" onClick={() => setShowImageModal(false)} className="text-xs text-muted hover:text-foreground">
              Close
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium">Image URL (or upload below)</span>
              <input
                className="focus-ring h-9 w-full rounded-xl border border-border bg-surface px-3 text-sm"
                placeholder="https://... or /api/public/media/..."
                value={imgUrl}
                onChange={(e) => setImgUrl(e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">SEO Alt Text (required)</span>
              <input
                className="focus-ring h-9 w-full rounded-xl border border-border bg-surface px-3 text-sm"
                placeholder="Describe what the image shows"
                value={imgAlt}
                onChange={(e) => setImgAlt(e.target.value)}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    await uploadAndInsertFile(f, imgAlt.trim() || undefined);
                    setImgAlt("");
                    setImgUrl("");
                    setShowImageModal(false);
                  }
                  e.target.value = "";
                }}
              />
              <Button size="sm" variant="secondary" loading={uploadingImg} onClick={() => fileRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" /> Upload from Device (Max 3MB)
              </Button>
            </div>
            <Button size="sm" variant="primary" onClick={handleInsertImage} disabled={!imgUrl.trim()}>
              Insert URL Image
            </Button>
          </div>
        </div>
      )}

      {showVideoModal && (
        <div className="border-b border-border bg-surface-2/30 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">
              Embed YouTube or Direct MP4 Video
            </p>
            <button type="button" onClick={() => setShowVideoModal(false)} className="text-xs text-muted hover:text-foreground">
              Close
            </button>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              className="focus-ring h-9 flex-1 rounded-xl border border-border bg-surface px-3 text-sm"
              placeholder="https://www.youtube.com/watch?v=... or https://.../demo.mp4"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
            />
            <Button size="sm" variant="primary" onClick={handleInsertVideo} disabled={!videoUrl.trim()}>
              Embed Video
            </Button>
          </div>
        </div>
      )}

      {showLinkModal && (
        <div className="border-b border-border bg-surface-2/30 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Insert / Edit Link</p>
            <button type="button" onClick={() => setShowLinkModal(false)} className="text-xs text-muted hover:text-foreground">
              Close
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {["/resume-builder", "/resume-score", "/blog", "/"].map((quick) => (
              <button
                key={quick}
                type="button"
                onClick={() => setLinkUrl(quick)}
                className="rounded-lg border border-border bg-surface px-2 py-1 text-xs hover:bg-surface-2"
              >
                {quick}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              className="focus-ring h-9 flex-1 rounded-xl border border-border bg-surface px-3 text-sm"
              placeholder="/resume-builder or https://example.com"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
            />
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <input type="checkbox" checked={linkNofollow} onChange={(e) => setLinkNofollow(e.target.checked)} />
              rel=&quot;nofollow&quot;
            </label>
            <Button size="sm" variant="primary" onClick={applyLink}>
              {linkUrl.trim() ? "Apply Link" : "Remove Link"}
            </Button>
          </div>
        </div>
      )}

      {/* Main Editor Surface */}
      {sourceMode ? (
        <textarea
          className="w-full min-h-[420px] bg-surface p-4 font-mono text-xs text-foreground focus:outline-none"
          value={value}
          onChange={(e) => {
            lastExternalValue.current = e.target.value;
            onChange(e.target.value);
          }}
        />
      ) : (
        <EditorContent editor={editor} />
      )}

      {/* Footer Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-2/30 px-4 py-2 text-xs text-muted">
        <span>Tip: Paste directly from ChatGPT / Claude / Docs (or Ctrl+V screenshots) — styles auto-clean for SEO &amp; theme.</span>
        <span className="tabular-nums">
          {words} words · ~{readingMin} min read · {chars} chars
        </span>
      </div>
    </div>
  );
}

function ToolBtn({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`focus-ring flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition disabled:opacity-40 ${
        active ? "bg-foreground text-background" : "text-muted hover:bg-surface hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function Sep() {
  return <span className="mx-1 h-5 w-px bg-border" aria-hidden />;
}
