// A block of tabs as the editor draws it: a pill for each tab in a row, and under them the
// blocks of the one that shows (shown-tabs.ts). A press shows a tab, and a press on the one that
// shows opens its menu. The arrows go from one to the next, Alt and an arrow or dragging puts
// them in order, and "+" makes one more. In a text that shows all of them there are no pills:
// each has its name over its blocks. In a picture for Claude the first one stands under the
// pills, as the person sees it, and the others under their names.

import { t } from "@loom/language";
import { tabIn, type TabAttrs } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { Panel } from "@loom/ui/components/panel";
import { Popover, PopoverAnchor } from "@loom/ui/components/popover";
import { cn } from "@loom/ui/lib/class-names";
import type { Node } from "@tiptap/pm/model";
import { Selection } from "@tiptap/pm/state";
import {
  NodeViewContent,
  NodeViewWrapper,
  useEditorState,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { Plus } from "lucide-react";
import {
  use,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { OtherName } from "../databases/name-field.tsx";
import { DropLine, stepped, useDragOrder, useFocusAfter } from "../databases/use-drag-order.tsx";
import { isText } from "../find/drawn-text.ts";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { TreeDropdownItems, type TreeMenuItem } from "../shell/tree-menu.tsx";
import { IconPanel } from "./icon-panel.tsx";
import { useInPicture } from "./may-draw.tsx";
import { RowIcon } from "./page-icon.tsx";
import { CopyPartLinkContext } from "./part-links.ts";
import { showsAllTabs, shownTab, showTab } from "./shown-tabs.ts";
import { addTab, changeTab, placeTab, removeTab, tabAt } from "./tab-editing.ts";

const platform = detectPlatform();

export function TabsView({ editor, node, getPos }: ReactNodeViewProps) {
  const inPicture = useInPicture();
  const inTurn = !showsAllTabs(editor.state);
  return (
    <NodeViewWrapper data-in-turn={inTurn ? "" : undefined}>
      {(inTurn || inPicture) && <Pills {...{ editor, node, getPos }} />}
      <NodeViewContent />
    </NodeViewWrapper>
  );
}

/** What one tab holds. Its name stands over it only where all of them show. */
export function TabView({ editor, node, getPos }: ReactNodeViewProps) {
  const inPicture = useInPicture();
  const { title, icon } = tabIn(node)!;
  const name = title || t("pages.tabs.untitled");
  const empty = { "--empty": JSON.stringify(t("pages.tabs.empty")) } as CSSProperties;
  if (!showsAllTabs(editor.state)) {
    return (
      <NodeViewWrapper role="tabpanel" aria-label={name} style={empty}>
        <NodeViewContent />
      </NodeViewWrapper>
    );
  }
  const isUnderPills = inPicture && editor.state.doc.resolve(getPos()!).index() === 0;
  return (
    <NodeViewWrapper role="group" aria-label={name}>
      {!isUnderPills && (
        <div contentEditable={false} className="tab-name">
          {icon !== null && <RowIcon icon={icon} />}
          <span className={cn(!title && "text-muted-foreground")}>{name}</span>
        </div>
      )}
      <NodeViewContent />
    </NodeViewWrapper>
  );
}

interface Tab extends TabAttrs {
  /** The same for as long as it is there, wherever it stands among them. */
  id: string;
  node: Node;
}

/** The tabs there are now: one that is the same or stands in the same place keeps its id. */
function tabsFrom(tabs: Node, before: readonly Tab[]): Tab[] {
  const kept = tabs.children.map((node) => before.find((each) => each.node === node)?.id);
  const taken = new Set(kept);
  return tabs.children.map((node, index) => {
    let id = kept[index];
    const there = before[index]?.id;
    if (id === undefined && there !== undefined && !taken.has(there)) id = there;
    id ??= globalThis.crypto.randomUUID();
    taken.add(id);
    return { id, node, ...tabIn(node)! };
  });
}

function useTabs(node: Node): readonly Tab[] {
  const [now, setNow] = useState(() => ({ node, tabs: tabsFrom(node, []) }));
  if (now.node === node) return now.tabs;
  const next = { node, tabs: tabsFrom(node, now.tabs) };
  setNow(next);
  return next.tabs;
}

function Pills({ editor, node, getPos }: Pick<ReactNodeViewProps, "editor" | "node" | "getPos">) {
  const { view } = editor;
  const { editable, nth } = useEditorState({
    editor,
    selector: (now) => {
      const at = getPos();
      const shows = at === undefined ? null : shownTab(now.editor.state, at);
      return { editable: now.editor.isEditable, nth: shows ?? 0 };
    },
  });
  const copyLink = use(CopyPartLinkContext);
  const tabs = useTabs(node);
  const ids = tabs.map(({ id }) => id);
  const shown = tabs[nth]?.id ?? ids[0]!;

  const row = useRef<HTMLDivElement>(null);
  const pillOf = (id: string) => row.current?.querySelector<HTMLElement>(`[data-tab-id="${id}"]`);
  const [menu, setMenu] = useState<string | null>(null);
  const [naming, setNaming] = useState<{ id: string; at: HTMLElement; isNew: boolean } | null>(
    null,
  );
  const [picking, setPicking] = useState<{ id: string; at: HTMLElement } | null>(null);
  /** It was just made, and gets its name once its pill is there. */
  const toName = useRef(false);
  useLayoutEffect(() => {
    const last = tabs.at(-1)!;
    const at = toName.current && last.id === shown && pillOf(last.id);
    if (!at) return;
    toName.current = false;
    setNaming({ id: last.id, at, isNew: true });
  });

  /** Does something to these tabs, where they stand by now. */
  const act = (doIt: (at: number) => void) => {
    const at = getPos();
    if (at !== undefined) doIt(at);
  };
  const actOn = (id: string, doIt: (at: number) => void) =>
    act((at) => doIt(tabAt(view, at, ids.indexOf(id))));
  const show = (id: string) => actOn(id, (at) => showTab(view, at));
  const goInto = (id: string) => {
    actOn(id, (at) => {
      const { tr } = view.state;
      view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(at + 1))));
    });
    view.focus();
  };

  const place = (id: string, before: string | null) =>
    act((at) => placeTab(view, at, ids.indexOf(id), before === null ? null : ids.indexOf(before)));
  const order = useDragOrder({ ids, across: true, withheld: !editable, place });
  const focusAfter = useFocusAfter(ids);
  const step = (id: string, by: 1 | -1) => {
    const before = stepped(ids, id, by);
    if (before === undefined) return;
    focusAfter(() => pillOf(id));
    order.glides();
    place(id, before);
  };

  const onKeyDown = (event: KeyboardEvent, id: string) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (by) {
      event.preventDefault();
      if (event.altKey) return editable ? step(id, by) : undefined;
      const next = ids[ids.indexOf(id) + by];
      if (next === undefined) return;
      show(next);
      pillOf(next)?.focus();
    } else if (event.altKey) return;
    else if (event.key === "ArrowDown") {
      event.preventDefault();
      goInto(id);
    } else if (event.key === "Escape") {
      event.preventDefault();
      view.focus();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (id !== shown) show(id);
      else if (editable) setMenu(id);
    }
  };

  const itemsOf = ({ id, icon }: Tab): TreeMenuItem[] => [
    {
      label: t("pages.tabs.rename"),
      run: () => setNaming({ id, at: pillOf(id)!, isNew: false }),
    },
    {
      label: t(icon === null ? "pages.tabs.addIcon" : "pages.tabs.changeIcon"),
      run: () => setPicking({ id, at: pillOf(id)! }),
    },
    ...(copyLink
      ? [{ label: t("shell.copyLink"), run: () => actOn(id, (at) => copyLink(view, at)) }]
      : []),
    {
      label: t("pages.tabs.left"),
      separated: true,
      keys: formatChord("Alt+ArrowLeft", platform),
      withheld: ids[0] === id ? t("pages.tabs.first") : null,
      run: () => step(id, -1),
    },
    {
      label: t("pages.tabs.right"),
      keys: formatChord("Alt+ArrowRight", platform),
      withheld: ids.at(-1) === id ? t("pages.tabs.last") : null,
      run: () => step(id, 1),
    },
    // Undo brings it back, as it does a block.
    {
      label: t("shell.delete"),
      separated: true,
      run: () => {
        focusAfter(() => row.current?.querySelector<HTMLElement>("[aria-selected=true]"));
        act((at) => removeTab(view, at, ids.indexOf(id)));
      },
    },
  ];

  const named = tabs.find(({ id }) => id === naming?.id);
  const pictured = tabs.find(({ id }) => id === picking?.id);
  const closeNaming = () => {
    setNaming(null);
    // One that is new is written in next. The panel gives the focus back first.
    if (naming?.isNew) setTimeout(() => !view.isDestroyed && view.focus());
  };
  return (
    <div ref={row} contentEditable={false} className="tab-pills">
      <div role="tablist" aria-label={t("pages.tabs.all")} className="contents">
        {tabs.map((tab, index) => {
          const { id, title, icon } = tab;
          const isShown = id === shown;
          return (
            <span
              key={id}
              role="presentation"
              // The grip stands beside it (block-grip.tsx).
              {...(index === 0 && { "data-first-line": "" })}
              className={cn(
                "relative flex max-w-full min-w-0",
                order.isDragged(id) && "opacity-50",
              )}
              {...order.target(id)}
            >
              <DropLine across edge={order.lineAt(id)} />
              <DropdownMenu
                modal={false}
                open={menu === id}
                // Only what is below opens it: a press may become a drag.
                onOpenChange={(open) => !open && setMenu(null)}
              >
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="pill"
                    size="pill"
                    role="tab"
                    data-tab-id={id}
                    aria-selected={isShown}
                    aria-haspopup={isShown && editable ? "menu" : undefined}
                    aria-expanded={isShown && editable ? menu === id : undefined}
                    tabIndex={isShown ? 0 : -1}
                    title={title}
                    className="max-w-56 min-w-0 shrink"
                    {...isText}
                    {...order.source(id)}
                    // The caret stays in the text, and a phone's keyboard as it was.
                    onMouseDown={(event) => view.hasFocus() && event.preventDefault()}
                    onClick={() => {
                      if (!isShown) show(id);
                      else if (editable) setMenu(id);
                    }}
                    onKeyDown={(event) => onKeyDown(event, id)}
                  >
                    {icon !== null && <RowIcon icon={icon} />}
                    <span className="truncate">{title || t("pages.tabs.untitled")}</span>
                  </Button>
                </DropdownMenuTrigger>
                <TreeDropdownItems align="start" items={itemsOf(tab)} />
              </DropdownMenu>
            </span>
          );
        })}
      </div>
      {editable && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("pages.tabs.add")}
          title={t("pages.tabs.add")}
          onClick={() => {
            toName.current = true;
            act((at) => addTab(view, at));
          }}
        >
          <Plus />
        </Button>
      )}
      {naming && named && (
        <Panel
          key={named.id}
          open
          anchor={naming.at}
          title={t(naming.isNew ? "pages.tabs.new" : "pages.tabs.renameThis")}
          onClose={closeNaming}
        >
          <OtherName
            name={named.title}
            whole={naming.isNew}
            troubleWith={() => null}
            keep={(title) => actOn(named.id, (at) => changeTab(view, at, { title }))}
            close={closeNaming}
          />
        </Panel>
      )}
      {picking && pictured && (
        <Popover open onOpenChange={(open) => !open && setPicking(null)}>
          <PopoverAnchor virtualRef={{ current: picking.at }} />
          <IconPanel
            icon={pictured.icon}
            onPick={(icon, goesOn) => {
              actOn(pictured.id, (at) => changeTab(view, at, { icon }));
              if (!goesOn) setPicking(null);
            }}
            onRemove={
              pictured.icon === null
                ? undefined
                : () => {
                    actOn(pictured.id, (at) => changeTab(view, at, { icon: null }));
                    setPicking(null);
                  }
            }
            onClosed={() => picking.at.focus()}
          />
        </Popover>
      )}
    </div>
  );
}
