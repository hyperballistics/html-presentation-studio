# Operations

Use this reference only when the target workspace's own documentation does not answer a command or lifecycle question.

## Commands

Run from the target workspace root:

```sh
npm run check                 # structure, model, projection, fonts
npm test                      # temporary-copy integration tests
npm start -- --port <port>    # local-only workbench
npm run export -- html --out <directory>
npm run export -- pdf --out <file.pdf>
```

The server binds to loopback only. Use one workbench instance per workspace, one designated writer per page, and serialized edits to shared files such as the manifest and storyline. Do not proxy the workbench or edit source files by hand while it is running.

## Draft Conflicts and Text Formatting

- On a conflicted page, the workbench opens the latest saved source in read-only mode. The banner identifies the workspace and page and shows the draft base and disk revision with their source modification times. Older drafts without recorded base times show an unknown time. Use **处理版本冲突** to switch between **查看最新源文件** and **查看旧草稿** while preserving the draft. **另存草稿副本** exports the draft regardless of the preview. Direct writeback remains blocked during a conflict. Discard only with the author's explicit confirmation.
- In Studio versions with double-click text editing, click once to select and drag to move. Double-click to edit at the clicked position, or press `F2` with the selected text object and the canvas focused. The inline editor expands within the canvas and scrolls for long text without resizing the object. Press `Esc` to exit editing.
- Under **属性 → 文本**, color and bold apply to selected characters, or to the entire text box when no characters are selected. A whole-box change replaces local overrides for that property only. **恢复默认** clears local color overrides in the current scope. These styles live in `slide-model` and carry through playback and export. Check the target workbench supports the range fields before writing them to an existing workspace.

## Picture Resize

In supported workbenches, **图片 → 缩放模式** defaults to proportional resizing of the current frame. Drag the handle, use its arrow keys, or edit width or height in Properties. Choose **自由拉伸** to resize the axes independently and stretch the visible image, including any applied crop. The mode is undoable and is saved to the page only through writeback; use a compatible Studio to reopen a page written with free stretch.

## Selective Export and Comments

- In Studio, when no canvas object is selected and focus is not in an input, use **← / →** to turn pages. The outline follows the active page and scrolls its thumbnail into view. See the workspace README for shortcuts and exceptions.
- **条件导出** combines selected sections, individual pages, and outline-number ranges. If **导出顺序** is available, move rows for this export only. The page-range input still uses original outline numbers. HTML produces one offline file, including for multiple pages. A UI export can include drafts; it does not write source.
- **批注** in the top toolbar switches the right sidebar between Properties and the current page’s discussions. Use **新建** to comment on the whole page or an object; switching back preserves the selection and unsent text. Open a discussion to reply, resolve, or reopen it. A missing object does not delete its thread. Posted comments are saved in `.runtime/reviews/`, independent of source, browser drafts, and SOP approvals. Resolving a thread does not authorize a write or approve a page. Git does not transfer the local review store.
- In versions that support offline review, ordinary Studio HTML exports allow comments by default but do not include existing threads unless selected. Review copies open in a single-slide player; click the page count to jump, and use the comment icon to open or close review without losing text. Return a downloaded commented HTML copy or feedback JSON via **批注 → ⋯ → 导入审阅反馈**. Preview and confirm the selected pages; an export from another workspace can only be previewed. PDF and command-line exports do not carry comments. For exact controls and workspace migration, use the workspace README.

### Review handoff

For ordinary review across sessions or clients, use Studio's page or object comment when available. When relaying a browser comment, use this format in the handoff:

```text
Workspace: <target workspace>
Page: <stable page ID> | <visible page number and title, if available>
Reviewed state: <saved revision, browser draft, or export identifier>
Target: <object ID, or marked screenshot or distinctive nearby text>
Request: <user's note and any explicit scope or authorization>
```

Match the page ID and reviewed state against the target before editing. A visible number can differ from outline position. If the viewport coordinates are the only clue and the current page cannot be established, ask for the page or a screenshot with enough context to identify it. If the reviewed state differs from the writable source, inspect the affected scope and preserve the user's latest edits. For a user-edited page, reload the authorized baseline before working on the requested dimension, such as layout or copy. Treat a comment or screenshot as review evidence. Use the workspace's normal authorization and version checks for writeback and the dedicated protocol for single-object proposals.

## Smart Drag Alignment

In workbenches with smart alignment, drag a picture, text box, or group near a page or object edge or center line to snap along either axis. The dashed guides are preview-only. Hold `Alt` (`⌥ Option` on Mac) while dragging to bypass snap, then release the key to restore it. Press `Esc` to cancel the drag. Dropping records one undoable draft change; no guides are saved or exported.

## Written-back Context

In Studio versions with **写回全部草稿** (Write Back All Drafts), the user reviews one list of changed pages in the current workspace and confirms once. Only eligible pages are written, each with its own source revision check. Retain conflicts and failed drafts; do not resolve them with timestamp-based overwrite or an automatic merge. An unmodified current page follows the latest committed source, not another tab's unsaved edits. Pages required to take effect together still use the authorized chapter batch entry, not this toolbar action. The installed Skill never applies browser drafts on the user's behalf.

In workspaces that support `npm run context`, successful source writes, named checkpoints and outline changes refresh `.runtime/context/PAGE-FACTS.md` rather than rewriting editorial Markdown. Run `npm run context -- check` before cross-page handoff; if the cache is missing or stale, run `npm run context -- sync`. In the editor, use **同步上下文** next to **写回全部草稿** to do the same check and refresh, with a pending-review count. Neither workflow approves a storyline or reads browser drafts. `check` can pass with pages still awaiting review.

If a page is flagged, compare its written-back entity with its `STORYLINE.md` row and relevant `section.md`. Update only affected summaries, flow and context. The author can record confirmation with `npm run context -- review "<page-id>"`. Visual changes may still alter meaning even without an automated flag. The cache and confirmation records are local; regenerate the cache in copied workspaces. If the refresh fails after a source write, fix the cause then sync again; do not repeat the source write just to rebuild the cache. In older workspaces without this command, compare targeted entities and editorial pointers manually rather than upgrading the workspace implicitly.

## Failure Handling

- If tests cannot listen on loopback because of sandbox policy, rerun with narrowly scoped escalation; do not rewrite tests to avoid the permission.
- If the structural check fails, treat the listed page or manifest as the actual target. Do not modify generated display HTML directly.
- If an export directory is incomplete, choose another destination or let the user remove it explicitly. Do not silently overwrite.
- If a write lock remains after a crash, first confirm no writer is running and preserve the runtime directory before handling the empty lock.

## Scope

The workspace is not a PPTX reader/writer, arbitrary DOM importer, cloud service, or multi-user editor. Do not add those capabilities during an ordinary presentation task.
