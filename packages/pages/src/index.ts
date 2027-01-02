// What a Page's text is made of and how its copies are kept the same, for the
// server and the web app alike.

export * from "./align.ts";
export * from "./attachment-blocks.ts";
export { blockCode } from "./block-code.ts";
export * from "./blocks.ts";
export {
  columnParts,
  ownWidths,
  widestBeside,
  widthsLike,
  widthsOf,
  withEdgeMoved,
  withWidth,
} from "./column-widths.ts";
export * from "./dates-in-text.ts";
export {
  equationAttribute,
  equationBlockNode,
  equationIn,
  equationNode,
  equationsIn,
  type EquationInText,
} from "./equations.ts";
export {
  embedAddress,
  embedHeights,
  embedIn,
  siteOf,
  type EmbedAttrs,
  type EmbedHeight,
} from "./embed-block.ts";
export * from "./embed-frame.ts";
export { addressInCode, embeddedAs, type Embedded } from "./embedded-sites.ts";
export { cardColourOf, isCard } from "./card-block.ts";
export * from "./format.ts";
export { glanceAt } from "./glance.ts";
export { leafWords } from "./leaf-words.ts";
export { lineBreakAttribute, saysBreak } from "./line-break.ts";
export { openingOf } from "./opening.ts";
export * from "./lines-said.ts";
export * from "./links.ts";
export { looksIn, lookOfWords } from "./looking-words.ts";
export * from "./marked-changes.ts";
export * from "./picture-lines.ts";
export * from "./parts.ts";
export * from "./plain-words.ts";
export * from "./schema-kept.ts";
export {
  headingLevelOf,
  lookOf,
  mostColumns,
  syncedIdOf,
  type FoldLevel,
} from "./section-blocks.ts";
export * from "./steps-between.ts";
export * from "./sync.ts";
export { evened, syncedIn, withSynced, type Evened } from "./synced-blocks.ts";
export { tabIn, tabInWords, withTabNames, type TabAttrs } from "./tab-blocks.ts";
export { blocksUnder, titledBlocks, type TitledBlocks } from "./titled-blocks.ts";
export { rowsInTable, type TableRows } from "./table-rows.ts";
export * from "./taken-back.ts";
export {
  changesToName,
  stepsBeside,
  wordsToCopy,
  type NamedChange,
  type Unsent,
} from "./unsent.ts";
export {
  customBlockAsHtml,
  customBlockIn,
  customBlocksIn,
  type CustomBlockAttrs,
} from "./custom-block-in-text.ts";
export { newRowAsHtml, newRowIn, newRowsIn, type NewRowAttrs } from "./new-row-block.ts";
export { aboutIn } from "./set-up-steps.ts";
export {
  blockOfViews,
  everyViewIn,
  setViewBlock,
  viewAsHtml,
  viewIn,
  viewsIn,
  viewsOfBlock,
  type ViewAttrs,
  type ViewInBlock,
} from "./view-block.ts";
export { loomAddressed, typedAddress, webAddress } from "@loom/contract";
