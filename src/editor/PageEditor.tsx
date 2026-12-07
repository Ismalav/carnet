import { useEffect, useMemo, useRef } from "react";
import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";
import { filterSuggestionItems } from "@blocknote/core";
import { withCollaboration } from "@blocknote/core/yjs";
import { fr } from "@blocknote/core/locales";
import {
  useCreateBlockNote,
  SuggestionMenuController,
  getDefaultReactSlashMenuItems,
  DefaultReactSuggestionItem,
} from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import { schema, CarnetEditor } from "./schema";
import {
  contentFragment,
  createPage,
  createDatabase,
  getSnapshot,
  isInTrash,
  displayTitle,
  defaultIcon,
  touchPage,
  updatePage,
  usePage,
} from "../store/doc";
import { fileToStorableUrl } from "../lib/files";
import { navigate } from "../lib/router";
import { Icon } from "../ui/Icon";
import type { ViewType } from "../store/types";

// Éditeurs ouverts (pour l'export Markdown depuis le menu de la page)
export const openEditors = new Map<string, CarnetEditor>();

const deviceColor = ["#e57373", "#64b5f6", "#81c784", "#ffb74d", "#ba68c8"][Math.floor(Math.random() * 5)];

export function PageEditor({ pageId, dark, editable }: { pageId: string; dark: boolean; editable: boolean }) {
  const fragment = useMemo(() => contentFragment(pageId), [pageId]);
  const page = usePage(pageId);
  const containerRef = useRef<HTMLDivElement>(null);
  const lastTouch = useRef(0);

  const editor = useCreateBlockNote(
    withCollaboration({
      schema,
      dictionary: {
        ...fr,
        placeholders: { ...fr.placeholders, default: "Écris, ou tape « / » pour les commandes, « @ » pour lier une page…" },
      },
      uploadFile: async (file: File) => fileToStorableUrl(file),
      collaboration: {
        fragment,
        user: { name: "Moi", color: deviceColor },
        showCursorLabels: "activity",
      },
    }),
    [pageId]
  ) as unknown as CarnetEditor;

  useEffect(() => {
    openEditors.set(pageId, editor);
    return () => {
      if (openEditors.get(pageId) === editor) openEditors.delete(pageId);
    };
  }, [pageId, editor]);

  // Contenu initial (modèles, import Markdown)
  useEffect(() => {
    const md = page?.initMarkdown;
    if (!md) return;
    const t = setTimeout(async () => {
      try {
        const blocks = await editor.tryParseMarkdownToBlocks(md);
        const doc = editor.document;
        const isEmpty =
          doc.length <= 1 && (!doc[0] || !(doc[0].content as any[])?.length);
        if (isEmpty) editor.replaceBlocks(doc, blocks as any);
        else editor.insertBlocks(blocks as any, doc[doc.length - 1], "after");
      } finally {
        updatePage(pageId, { initMarkdown: undefined });
      }
    }, 50);
    return () => clearTimeout(t);
  }, [page?.initMarkdown, editor, pageId]);

  const onChange = () => {
    // Date de modification : uniquement pour les modifications faites ici
    if (!containerRef.current?.contains(document.activeElement)) return;
    const now = Date.now();
    if (now - lastTouch.current > 10000) {
      lastTouch.current = now;
      touchPage(pageId);
    }
  };

  const slashItems = (): DefaultReactSuggestionItem[] => {
    const subPage = (title: string, subtext: string, aliases: string[], icon: string, make: () => string): DefaultReactSuggestionItem => ({
      title,
      subtext,
      aliases,
      group: "Pages",
      icon: <span style={{ fontSize: 16 }}>{icon}</span>,
      onItemClick: () => {
        const id = make();
        const cur = editor.getTextCursorPosition().block;
        const isEmpty = !(cur.content as any[])?.length;
        const block = { type: "pageLink", props: { pageId: id } } as any;
        if (isEmpty) editor.replaceBlocks([cur], [block]);
        else editor.insertBlocks([block], cur, "after");
        navigate(id);
      },
    });
    const db = (t: ViewType, title: string, icon: string, al: string[]) =>
      subPage(title, "Base de données dans une sous-page", al, icon, () => createDatabase(pageId, t));
    return [
      subPage("Page", "Sous-page dans cette page", ["page", "sous-page", "subpage"], "📄", () => createPage({ parentId: pageId })),
      db("table", "Base de données — Tableau", "🗃️", ["table", "tableau", "database", "bdd", "base"]),
      db("board", "Base de données — Kanban", "🗂️", ["kanban", "board", "tableau"]),
      db("calendar", "Base de données — Calendrier", "📅", ["calendrier", "calendar", "agenda"]),
      db("list", "Base de données — Liste", "📋", ["liste", "list"]),
      db("gallery", "Base de données — Galerie", "🖼️", ["galerie", "gallery"]),
      {
        title: "Lien vers une page",
        subtext: "Mentionner une page existante (ou tape « @ »)",
        aliases: ["lien", "link", "mention"],
        group: "Pages",
        icon: <Icon name="link" />,
        onItemClick: () => editor.insertInlineContent(["@"] as any),
      },
    ];
  };

  const mentionItems = (query: string): DefaultReactSuggestionItem[] => {
    const { pages } = getSnapshot();
    const q = query.toLowerCase();
    const res: DefaultReactSuggestionItem[] = [];
    pages.forEach((p) => {
      if (p.id === pageId || isInTrash(pages, p.id)) return;
      if (q && !displayTitle(p).toLowerCase().includes(q)) return;
      res.push({
        title: displayTitle(p),
        icon: <span style={{ fontSize: 16 }}>{defaultIcon(p)}</span>,
        group: "Pages",
        onItemClick: () => editor.insertInlineContent([{ type: "mention", props: { pageId: p.id } } as any, " "]),
      });
    });
    if (query.trim()) {
      res.push({
        title: `Nouvelle sous-page « ${query} »`,
        icon: <Icon name="plus" />,
        group: "Créer",
        onItemClick: () => {
          const id = createPage({ parentId: pageId, title: query });
          editor.insertInlineContent([{ type: "mention", props: { pageId: id } } as any, " "]);
        },
      });
    }
    return res.slice(0, 40);
  };

  return (
    <div ref={containerRef} className="editor-wrap">
      <BlockNoteView
        editor={editor as any}
        theme={dark ? "dark" : "light"}
        slashMenu={false}
        editable={editable}
        onChange={onChange}
      >
        <SuggestionMenuController
          triggerCharacter="/"
          getItems={async (query) =>
            filterSuggestionItems([...getDefaultReactSlashMenuItems(editor as any), ...slashItems()], query)
          }
        />
        <SuggestionMenuController triggerCharacter="@" getItems={async (query) => mentionItems(query)} />
      </BlockNoteView>
    </div>
  );
}
