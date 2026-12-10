# Verification

Use this reference only when HTML UI, layout, interaction, player behavior, or an exported artifact must be checked visually.

For presentation content review, use the target workspace's production or review instructions to decide what must be visible. The technical checks below do not replace those checks or the user's approval.

## Required Checks

1. Run the closest non-visual validation first:

   ```sh
   npm run check
   ```

2. Reuse the designated workspace and its local workbench if it is already running. Otherwise use a permitted loopback port. Temporary test fixtures below are for validating changes to Studio itself, not a second review version of a presentation.

3. Open the workbench and verify the actual target state, not merely that a page loads. When checking written-back pages, avoid overlaying browser drafts. For a required export, open what the recipient will receive in the intended viewing conditions.

## What To Verify

- Target pages render without overlap, clipped controls, blank canvases, or broken assets.
- Interaction relevant to the change works: selection, edit, layer movement, player navigation, or animation as applicable.
- For canvas text editing, verify that one click selects without editing, a drag moves, and double-click places the caret (`F2` is the keyboard entry). Check that long text expands and scrolls without changing object geometry. Check multiline input, Chinese IME, plain-text paste and Studio undo/redo. Apply bold and color to a selection, confirm adjacent text retains its styling, and verify a collapsed selection applies formatting to the whole box. Approve writeback in the temporary copy, then reload and verify the text and style ranges persist.
- For editor page navigation, use a temporary multi-page copy: verify button and arrow-key navigation across sections, outline scroll-follow without reopening a closed outline, first/last limits, object nudging when selected, and draft recovery on return. Collapse the first section, reload, and check that the canvas loads without opening the section. Explicit navigation should still reveal the destination section when the outline and page list are open. Keep the bundled single-page example unchanged.
- For cross-section page moves, drag before and after another page and onto a collapsed or empty section. Verify the page ID, source revision, and browser draft survive, and the next approved writeback resolves to the new file path. Check that the manifest and storyline order match.
- Verify page deletion in a temporary copy: cancel, last-page guard, draft guard, fallback page, and source backup.
- For the Properties panel, test page, object, arrow, and multi-selection contexts. Check Enter/Space on group headers, persistence across refresh and selection changes, and that a manually collapsed pane stays closed. Check single-object alignment to the page, multi-object alignment to the selection, spacing of at least three units, group preservation, and undo.
- When changing drag alignment, verify that pictures, text boxes and groups snap on each axis, the dashed guides disappear on drop or cancellation, holding `Alt` (`⌥ Option` on Mac) bypasses snapping until released, and undo restores the original position. Check at two zoom levels.
- When changing marquee selection, start a drag in the editor margin, extend it past the canvas edge, and verify that preview and selection agree. Check cancellation and scrolling at a zoom level that clips the slide.
- When changing object duplication or clipboard behavior, verify that a copy near the lower-right corner visibly offsets. In a temporary two-page copy, paste from the toolbar and immediately after clicking the destination in the outline. Check that images, groups and internal connectors survive, external endpoints detach, and undo removes the pasted objects.
- Narrow and wide desktop viewports behave as intended; check mobile layout only when the change affects it.
- For picture resizing, check proportional scaling by drag, handle keys and Properties, including the canvas boundary. Switch to free stretch, resize one axis, and verify the visible crop in the editor and a static projection; check undo and reload.
- For conditional export, combine a section, individual pages, and a page range. Verify deduplication, default outline order, final page numbers and draft indicators. Move pages, switch formats, and verify the chosen order in the output without changing the outline. Reopen the dialog to check reset. Open the single multi-page HTML offline and check navigation and embedded fonts.
- For Studio comments, post on both a page and an object; check locating, reply, resolve/reopen, filtering and refresh. Remove the object in a temporary workspace and check that the thread remains. Confirm posting leaves the source, draft and chapter approvals unchanged. Do not report HTML review round-tripping as verified.
- Open exported HTML/PDF when the task concerns export fidelity. For mixed formats, check the PDF page count, order, and individual page sizes (e.g. `pdfinfo -f 1 -l <page-count>`). Check fit and a zoom level that requires scrolling; zoom must not change source geometry.

Report verification as separate layers:

- Structural check: command and result.
- Browser check: pages, states, and viewing conditions checked, results, and what was not checked. A screenshot, editor zoom, or structural test is not a proxy for acceptance of a different output or untested state.
- Human visual acceptance: pending unless the user explicitly accepted it.

Do not claim a layout is final from code review alone.
