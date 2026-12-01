# Verification

Use this reference only when HTML UI, layout, interaction, player behavior, or an exported artifact must be checked visually.

## Required Checks

1. Run the closest non-visual validation first:

   ```sh
   npm run check
   ```

2. Start the local workbench with an available loopback port.

3. Open the printed local address and verify the actual target state, not merely that a page loads.

## What To Verify

- Target pages render without overlap, clipped controls, blank canvases, or broken assets.
- Interaction relevant to the change works: selection, edit, layer movement, player navigation, or animation as applicable.
- For canvas text editing, verify click-to-caret, multiline input, Chinese IME, plain-text paste and Studio undo/redo. Apply bold and color to a selection, confirm adjacent text retains its styling, and verify a collapsed selection applies formatting to the whole box. Approve writeback in the temporary copy, then reload and verify the text and style ranges persist.
- For editor page navigation, use a temporary multi-page copy: verify button and arrow-key navigation across sections, outline scroll-follow without reopening a closed outline, first/last limits, object nudging when selected, and draft recovery on return. Collapse the first section, reload, and check that the canvas loads without opening the section. Explicit navigation should still reveal the destination section when the outline and page list are open. Keep the bundled single-page example unchanged.
- For cross-section page moves, drag before and after another page and onto a collapsed or empty section. Verify the page ID, source revision, and browser draft survive, and the next approved writeback resolves to the new file path. Check that the manifest and storyline order match.
- Verify page deletion in a temporary copy: cancel, last-page guard, draft guard, fallback page, and source backup.
- For the Properties panel, test page, object, arrow, and multi-selection contexts. Check Enter/Space on group headers, persistence across refresh and selection changes, and that a manually collapsed pane stays closed. Check single-object alignment to the page, multi-object alignment to the selection, spacing of at least three units, group preservation, and undo.
- When changing drag alignment, verify that pictures, text boxes and groups snap on each axis, the dashed guides disappear on drop or cancellation, holding `Alt` (`⌥ Option` on Mac) bypasses snapping until released, and undo restores the original position. Check at two zoom levels.
- When changing marquee selection, start a drag in the editor margin, extend it past the canvas edge, and verify that preview and selection agree. Check cancellation and scrolling at a zoom level that clips the slide.
- When changing object duplication or clipboard behavior, verify that a copy near the lower-right corner visibly offsets. In a temporary two-page copy, paste from the toolbar and immediately after clicking the destination in the outline. Check that images, groups and internal connectors survive, external endpoints detach, and undo removes the pasted objects.
- Narrow and wide desktop viewports behave as intended; check mobile layout only when the change affects it.
- For conditional export, combine a section, individual pages, and a page range. Verify deduplication, outline order, final page numbers and the draft indicators before confirming. Open the multi-page HTML offline and check page navigation and embedded fonts.
- Open exported HTML/PDF when the task concerns export fidelity. For mixed formats, check the PDF page count, order, and individual page sizes (e.g. `pdfinfo -f 1 -l <page-count>`). Check fit and a zoom level that requires scrolling; zoom must not change source geometry.

Report verification as separate layers:

- Structural check: command and result.
- Browser check: what was viewed and what passed.
- Human visual acceptance: pending unless the user explicitly accepted it.

Do not claim a layout is final from code review alone.
