# Official desktop message execution

Session Wall loads an unloaded task through `codex://threads/<id>`, verifies
that the writer belongs to the existing desktop application, then calls the
official queue. Text uses `codex queue`; images use `thread/queue/add` through a
short-lived protocol client because the CLI queue command rejects image attachments.
The public send handler does not create a web
executor or call `thread/resume` / `turn/start` on an independent app-server.
The task link can change the desktop's selected conversation.

The queue acknowledgement is shown as queued. Native transcript records provide
execution status and replies. Model and reasoning settings follow the native
task; explicit mismatches are rejected. The stop button opens the task in the
client, where the user stops it. Direct web interruption is not implemented.

If desktop ownership cannot be verified, input is not queued. There is no fallback
to a web executor. Catalog and transcript readers remain read-only and may use
separate protocol clients.

## Version and recovery

- Previous source: `40000a1073dcf5bd41df85267bdff5e3ca4f0602`.
- Previous Git tag: `session-wall/pre-official-app-20261011` (pushed).
- Implementation branch: `codex/official-app-send`.
- Verified implementation tag: `session-wall/official-app-20261011`.
- Runtime backup: `/Users/chenmayao/Library/Application Support/SessionWall/backup-official-app.QrJiRV`.
- The backup contains the prior executable, backend/frontend LaunchAgent plists,
  project selection configuration and a verified `source.bundle`.

For recovery, restore the tagged source on a clean checkout and the backed-up
backend executable. The frontend uses the checkout directly. Restart the Card
backend only after confirming it is not executing a task; no Codex history or
research files need to be restored.

## Validation on 2026-10-11

Local tests verify that both loaded and unloaded tasks use only the task link
and queue, and do not start an independent executor.

Two user-authorized messages were sent through the production HTTP endpoint to
the existing `Card 控制验证` task (`01a08089-fb23-7d42-bfe5-89a968d8a56a`):

- Initially not loaded: turn `01a128f5-c4f8-78e3-96f6-e92c57edac26`, reply
  `CARD_UNLOADED_OK`, completed in 5211 ms after turn start.
- Already open in the App: turn `01a128f6-6139-7712-ad86-cf932ddc6546`, reply
  `CARD_APP_OK`, completed in 1953 ms after turn start.

Both turns had only a user message and an assistant reply. The same official
desktop backend PID 95507 held the test task writer. The Card backend had no
execution child. Busy-task interruption and third-party-owned tasks were not
tested; model response latency is not guaranteed by this routing change.

## Images, 2026-10-24

The composer accepts file selection, drag/drop and clipboard images with removable
previews. Switching tasks clears unsent images. Text-only requests retain their
original plain-text format; image requests use multipart form data. Failed sends
retain the draft and previews. Supported formats are PNG, JPEG, WebP and GIF,
limited to 6 images, 8 MiB each and 32 MiB combined.

Images are stored privately under `~/Library/Application Support/SessionWall/uploads`.
Server-generated paths are passed as `localImage` queue inputs. A private mapping
from native client message ID to uploaded assets preserves previews after Codex
converts its persisted input to an inline image. The HTTP image route exposes only
these generated assets, not arbitrary local files. Files remain for delayed queue
consumption and chat history; uncertain submissions also retain their assets.
The protocol client only initializes and adds queue input; it never resumes a task
or starts a turn. Actual task execution remains with the desktop writer.

- Previous version tag: `session-wall/pre-images-20261024` (source `ac7183ab4`).
- Image version tag: `session-wall/images-20261024`.
- Branch: `codex/image-uploads`.
- Runtime/source backup: `/Users/chenmayao/Library/Application Support/SessionWall/backup-images.e2uvMZ`.
- Browser test: `e2e/session-board-image-uploads.spec.ts`; upload/paste/drop/removal,
  IME confirmation, plain text, failed drafts and task switching are covered with
  intercepted API requests.
- Authorized live image turn: `01a16c6b-3378-7db1-8921-07e5e32cf199`, answered
  `蓝色` for the generated blue image, without tools.
- Authorized live plain-text turn: `01a16c6b-a8a7-7602-bec5-ec8ad0e19ff8`, answered
  `CARD_TEXT_OK`, without tools.

To roll back this increment, use the pre-images tag and its backed-up executable.
Keep the uploads directory because native conversation history may reference it.

## Leader and office tree, 2026-11-27

Each project keeps its existing Leader assignment across catalog refreshes, without
a Leader selector in the page. A single legacy Router is assigned automatically.
Router remains a title compatibility alias, with no
separate Router office or second Leader. Existing conversations are preserved.

The Leader card never folds. Offices show compact employee counts; idle employees
are hidden behind an expand control. Running and pending-review employees remain
visible. Direct employee chats, original cards and the chat dialog are preserved.
Unclassified and historical chats remain in the collapsed other-conversation index.

Only Leader messages receive a bounded project roster and delegation instructions.
Execution still uses the official desktop queue. Native task tools create and
contact employees; results must be collected before reporting completion. Branch
motion comes from recorded native tool events, with no idle animation or invented
dispatches. Delegated employee turns do not request human review; a later direct
user turn does. Tool availability remains a property of the official client.

- Previous source: `193a0241a`.
- Checkpoint tag: `session-wall/pre-office-tree-20261127`.
- Implementation branch: `codex/leader-office-tree`.
- Implementation tag: `session-wall/office-tree-20261127`.
- Backup: `/Users/chenmayao/Library/Application Support/SessionWall/backup-office-tree.OXTLu2`
  (previous backend executable, LaunchAgent configuration and source bundle).

Validation includes model/organization unit tests, native-event and delegation
format tests, TypeScript, and browser coverage of the tree plus existing image and
text composition behavior. Card and Dialog JSX remain unchanged from the checkpoint.
The user-authorized real test ran through the production send endpoint in
`Card 控制验证` (`01a08089-fb23-7d42-bfe5-89a968d8a56a`): turn
`01a21ac1-e571-7131-a6bf-ba2b61f40c12` created employee
`01a21ac2-2e12-7b33-a6df-4d99bcb6aedf`, received `CARD_EMPLOYEE_READY`,
dispatched the receipt request, received `CARD_EMPLOYEE_OK`, archived the employee,
and returned `CARD_LEADER_OK`. The employee used no tools or research files.
The official desktop helper ownership check also covers the current Aperitif
helper path; it does not accept arbitrary helpers with the same executable name.

To roll back, restore the checkpoint source and backed-up backend executable;
leave native task history and uploads intact.

## Router is the Leader by default, 2026-11-27

The shared `neuro-ai-research-router` skill, profile, project template and current
pinned research projects now use the same Leader responsibilities: assign work,
follow actual progress, verify delivery and summarize. Dispatch is not a stopping
point. Existing Router identities and employee chats are preserved, without a
registry schema migration or new executor. The Leader message context asks an
existing conversation to reread the upgraded rules once for
`leader-dispatch-2026-11-27`; subsequent messages reuse them as appropriate.
Native tool availability and genuine approval requirements remain unchanged.

Pre-change checkpoint: `leader/pre-dispatch-20261127`. Original rule files,
including previously untracked or dirty project rules, are saved under
`/Users/chenmayao/Library/Application Support/SessionWall/backup-leader-skills-20261127-103258`.
Only the Leader instruction context changed in Card; employee text/image sending,
the original Dialog and all backend execution/queue handling remain unchanged.
