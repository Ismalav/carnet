import { BlockNoteSchema, defaultBlockSpecs, defaultInlineContentSpecs } from "@blocknote/core";
import { createReactBlockSpec, createReactInlineContentSpec } from "@blocknote/react";
import { usePage, displayTitle, defaultIcon } from "../store/doc";
import { navigate } from "../lib/router";

function PageLinkView({ pageId }: { pageId: string }) {
  const page = usePage(pageId);
  if (!page) return <div className="page-link-block missing">Page supprimée</div>;
  return (
    <div
      className={"page-link-block" + (page.trashed ? " trashed" : "")}
      contentEditable={false}
      onClick={() => navigate(pageId)}
    >
      <span className="page-link-icon">{defaultIcon(page)}</span>
      <span className="page-link-title">{displayTitle(page)}</span>
      {page.trashed && <span className="page-link-note">(corbeille)</span>}
    </div>
  );
}

export const PageLinkBlock = createReactBlockSpec(
  {
    type: "pageLink",
    propSchema: { pageId: { default: "" } },
    content: "none",
  },
  {
    render: ({ block }) => <PageLinkView pageId={block.props.pageId} />,
    toExternalHTML: ({ block }) => <p>[[page:{block.props.pageId}]]</p>,
  }
);

function MentionView({ pageId }: { pageId: string }) {
  const page = usePage(pageId);
  return (
    <span
      className="mention"
      contentEditable={false}
      onClick={(e) => {
        e.preventDefault();
        if (page) navigate(pageId);
      }}
    >
      <span className="mention-icon">{page ? defaultIcon(page) : "❓"}</span>
      <span className="mention-title">{page ? displayTitle(page) : "Page supprimée"}</span>
    </span>
  );
}

export const Mention = createReactInlineContentSpec(
  {
    type: "mention",
    propSchema: { pageId: { default: "" } },
    content: "none",
  },
  {
    render: (props) => <MentionView pageId={props.inlineContent.props.pageId} />,
  }
);

export const schema = BlockNoteSchema.create({
  blockSpecs: { ...defaultBlockSpecs, pageLink: PageLinkBlock() },
  inlineContentSpecs: { ...defaultInlineContentSpecs, mention: Mention },
});

export type CarnetEditor = ReturnType<typeof makeEditorType>;
function makeEditorType() {
  return null as unknown as import("@blocknote/core").BlockNoteEditor<
    typeof schema.blockSchema,
    typeof schema.inlineContentSchema,
    typeof schema.styleSchema
  >;
}
