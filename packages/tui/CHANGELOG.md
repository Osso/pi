# Changelog

## [Unreleased]

### Added

- Added protected `Editor.confirmAutocomplete()` so subclasses can apply the selected autocomplete suggestion the way `tui.select.confirm` does (port of upstream 27157503e)
- Added `decodeTypedText()`, the one rule for which key presses type text into a text field; `Input` uses it
- Added full-width render regions for same-height component updates without rendering the global component tree. Root layout callbacks record row bounds, descendant requests route to their registered boundary, successful writes synchronize the differential-render cache, and unsafe or height-changing updates fall back to normal rendering.
- Added a non-fallback render-region attempt for callers that must skip unsafe partial updates without scheduling a normal root render.
- Added bounded flow render regions so a registered flow component can append, update, or grow without rerendering earlier flow components. Cached downstream flow and bottom rows, terminal scrollback, registered regions, fixed cells, and the hardware cursor remain coherent; unsafe or shrinking updates fall back to normal root rendering (`render-region.test.ts`: "appends and routes a new descendant from an empty flow tail", "grows a flow tail without rendering surrounding components", "grows a visible flow tail while preserving terminal scrollback", "preserves a bottom hardware cursor while a flow tail grows", "shifts a fixed bottom cell after flow-tail growth", "shifts a registered bottom region after flow-tail growth", and "falls back to a normal root render when a flow tail shrinks").
- Added root flow/bottom composition and cache-synchronized fixed-cell updates for viewport-anchored interactive elements without global component-tree renders. Fixed-cell writes reject pending renders, stale terminal dimensions, hidden positions, and visible overlays; successful writes update the differential-render cache.
- Added Editor-owned working prompt animation with fixed-cell updates, custom/static/hidden frames, multiline prompt positioning, and idle prompt restoration.

### Changed

- `fuzzyFilter`'s `getText` may now return multiple candidate strings; each query token is scored against every candidate independently (best score wins) so a token cannot match by spanning two candidates.
- Reduced the default loader spinner refresh rate by increasing its interval from 80ms to 250ms.
- Changed Markdown streaming renders to cache top-level tokens with `renderCachedTokens`, reusing rendered and ANSI-wrapped output for unchanged tokens across render frames.
- TUI rendering now ignores terminal focus so shared-terminal viewers see updates regardless of focus, with render throttling and coalescing unchanged.

### Fixed

- Fixed regular mode clearing the screen and scrollback whenever an appended Kitty image reached past the bottom of the screen (port of upstream fd68df1cf, [#12548](https://github.com/earendil-works/pi/issues/12548))
- Fixed Kitty images disappearing in Konsole in both regular and fullscreen mode: `allocateImageId()` now returns IDs that fit a signed 32-bit integer, which Konsole requires (port of upstream ed0f27d62, [#12548](https://github.com/earendil-works/pi/issues/12548))
- Fixed a bare URL that runs into a very long line (for example a pasted base64 data URL) exhausting memory when rendered with OSC 8 hyperlinks: URLs over 8192 characters are now shown as plain text ([#12416](https://github.com/earendil-works/pi-mono/issues/12416))
- Fixed bracketed paste closing Ctrl+R history search instead of extending its search query
- Fixed narrow Markdown tables dropping wide characters when only some columns require two terminal cells
- Markdown lists and tables that render to more than about 125k lines no longer crash with `RangeError: Maximum call stack size exceeded`
- Fixed Markdown control stripping treating a cursor-movement sequence such as `ESC [1A` as running to the next `m`, which deleted the following text and styling or left `[1A` visible
- Fixed moving focus between components laid out by `RootCompositor` while an overlay was covered handing focus back to the overlay, so a still-visible selector lost its Enter key
- Fixed spaces in searchable settings queries being dropped, so multi-word searches such as `mode steering` match; Space still changes the selected value before a query is typed (port of upstream bf4a90d81)
- Kitty images are placed with less distortion and no longer reserve an extra empty row when the scaled height is a whole number of rows ([#8938](https://github.com/earendil-works/pi/issues/8938))
- Page Up and Page Down now refresh or close an open editor autocomplete menu, so a following Tab no longer applies the old line's suggestion to the line the cursor moved to
- `@` completion inside a filename replaces the rest of the path when CJK punctuation follows it
- `Input` undo restores the empty value after the first word typed following `setValue()`
- Fixed rows repeated in terminal scrollback when content above the viewport grew in the same frame that changed or appended visible rows
- Fixed a non-capturing overlay that ends right before the focused cursor moving the hardware cursor away from it
- Fixed file path completion missing paths after opening wrappers such as `(` or backticks and after CJK punctuation such as `：`
- Fixed Enter on an autocomplete menu submitting the prompt when the completed text started with `/`, such as a Tab path menu for an absolute path (`look at /tmp/fi`) or a slash command argument (`/open /tm`); Enter now submits only from the slash command name menu
- Fixed Markdown hiding the visible text of an HTML block that starts and ends with comments, such as `- <!-- a -->text<!-- b -->`
- Fixed undo after accepting a Ctrl+R history match identical to the draft discarding the draft instead of restoring its cursor
- `SelectList` renders line breaks in option labels as spaces without changing the selected item.
- The native detach focus fixture allows more time for runtime startup and cleans up its owned detach master even when the runtime does not report ready.
- Overlays without `maxHeight` clip to the available terminal rows within their margins instead of pushing base content into scrollback.
- Static and paused loaders refresh their colors when the active theme changes.
- Fuzzy search scores consecutive matches even when unrelated earlier characters also match the query.
- `SettingsList` keeps the highlighted setting when the search caret moves without changing the query.
- The native detach focus test fixture now resolves the selected executable using the caller's `PATH` before it isolates the PTY environment. An absolute path in `DTACH` is no longer required.
- `Input` keeps the cursor out of a grapheme that typed text joins (such as a flag's first half), and scrolls a wide character under the cursor fully into a narrow window instead of rendering a blank cursor.
- Backward word deletion and movement keep a combining mark with the punctuation it modifies, instead of stopping inside that grapheme.
- `Editor.isHistorySearchActive()` reports whether Ctrl+R history search is open, so wrappers that intercept Escape can let the editor cancel the search.
- Markdown tables narrowed to fit the width keep two cells per column when there is room, so a column of wide (CJK) characters no longer renders blank.
- Editor vertical movement keeps the aimed terminal-cell column after landing inside a wide grapheme, so the next Up or Down no longer drifts one column left.
- `TruncatedText` stops at CRLF and lone CR line breaks, so a carriage return no longer lets the padding erase the first line.
- Ctrl+R history previews correctly highlight the first case-insensitive match even when Unicode lowercasing changes text length.
- `SelectList` and `SettingsList` handle `tui.select.pageUp`/`pageDown` (a searchable `SettingsList` used to reset to the first row); `SettingsList` checks the cancel binding before its Space shortcut, and clips labels wider than the label column so values stay aligned.
- Viewport-only repaints (same-size resize, content shrinking upward) delete Kitty images that left the repainted rows and clear an image's reserved rows before drawing it, instead of erasing the image afterwards.
- iTerm2 inline images pass their reserved row count as the image height, so `maxHeightCells` limits the drawn image and not only the layout.
- Terminal output no longer rewrites Thai and Lao AM vowels inside escape sequences, which changed OSC 8 hyperlink URLs; an overlay that ends inside a wide character no longer shifts the following text one column left.
- Key handling fixes: modified Escape bindings such as `shift+escape` now match their Kitty and modifyOtherKeys sequences; Kitty Backspace (code point 127) and C1 controls are no longer decoded as printable text, so an unbound Backspace no longer inserts DEL; `parseKey()` recognizes the `\x1b[1~`/`\x1b[7~` Home and `\x1b[4~`/`\x1b[8~` End sequences that `matchesKey()` accepts.
- `Input.setValue()` clears the undo history, so undo no longer restores a value from before the load (for example a previous session name in the `/resume` rename field); a paste that joins a grapheme with the following text (such as two regional indicators) no longer leaves the cursor inside it.
- Completing an `@` path with the cursor inside the filename replaces the rest of the path instead of leaving a duplicate suffix and closing quote.
- Down no longer gets stuck at the start of a wrapped paste marker at the end of the text; it moves the cursor past the marker.
- Alt+Y replaces the previous yank correctly when that yank joined the following character into one grapheme, such as a flag.
- Ctrl+K and Alt+D at the end of a line no longer leave the cursor inside a flag or other grapheme formed by joining the lines.
- The editor expands only the exact marker it inserted for a large paste; a later paste or typed text that reuses the paste number stays literal.
- Fuzzy matching folds Greek final sigma, so an uppercase query such as `ΟΣ` matches `ΟΣΛΟ`
- Completing a slash command with the cursor inside its name replaces the whole name instead of keeping the text after the cursor (`/mod|el sonnet` no longer becomes `/model el sonnet`)
- `@` file completion matches mixed-case queries case-insensitively (`@Read` finds `README.md`), an explicit `@.git/` query no longer lists `.git` contents, and Tab after a slash command and a space (`/model `) opens argument completion again.
- Fixed `Input` paste keeping tmux CSI-u control keys (`\x1b[106;5u`) and DEL/C1 control bytes in the value, where a pasted `\x9b` sequence reached the terminal when the line was rendered
- Fixed `Input` word movement at the line edge (Alt+F at the end, Alt+B at the start) not breaking kill accumulation, so the next Ctrl+W joined an earlier kill
- Fixed kitty F1, F2 and F4 release and repeat events (`CSI 1;<mod>:<event> P/Q/S`) not being recognized, so a shortcut bound to one of these keys fired again on key release (completes the port of upstream deb12d78e, [#11468](https://github.com/earendil-works/pi-mono/issues/11468))
- Fixed `Input` and `Editor` leaving the cursor inside a flag emoji when a delete joined two regional indicators (for example deleting `x` from `🇺x🇸`), so the next typed character split the flag
- Fixed `@` file suggestions returning nothing for a query that starts with `-` (for example `@-draft`); fd read the query as an option
- Fixed legacy alt+symbol input (`ESC` followed by a symbol such as `.` or `,`) not matching `alt+.`-style keybindings (port of upstream 8479bd847, [#6523](https://github.com/earendil-works/pi-mono/issues/6523))
- Fixed `Input` dropping shifted keys sent as xterm modifyOtherKeys sequences, for example shift+space under tmux extended keys (`ESC[27;2;32~`). Single-line inputs such as the `ask_questions` free-text answer did not print a space for shift+space.
- Fixed rows that were already in scrollback being written into it again when content above the viewport grew or shrank, for example when a scrolled-off Markdown table re-rendered with more rows.
- Fixed OSC 8 hyperlink detection for Alacritty, which sets `TERM=alacritty` or `ALACRITTY_WINDOW_ID` but not `TERM_PROGRAM` ([#11777](https://github.com/earendil-works/pi-mono/issues/11777))
- The terminal cursor, bracketed paste and keyboard modes are restored when the process exits without `TUI.stop()`, for example through `process.exit()` in an extension; the shell was left with a hidden cursor ([#11170](https://github.com/earendil-works/pi-mono/issues/11170))
- `Input`, `SelectList` and `SettingsList` no longer render lines wider than a 1- to 3-column terminal; opening `/settings` or a selector at such a width crashed pi with a line-width error
- `Box` shrinks its horizontal padding when the width cannot hold it, so a user message submitted in a 1- or 2-column terminal no longer crashes pi with a line-width error
- A terminal reply such as the OSC 11 background-color answer that arrives in pieces (for example over SSH) is no longer turned into typed text and a Ctrl+G keypress; typing Alt+] followed by text still works
- Text wrapping, markdown rendering and render regions no longer crash with `RangeError: Maximum call stack size exceeded` on text that wraps to more than about 125k lines ([#8036](https://github.com/earendil-works/pi-mono/issues/8036))
- Fixed cursor markers reaching the terminal as raw `ESC _pi:c BEL` APC sequences when a frame held more than one, or when an overlay slice carried one in from the left (ported from upstream [#9441](https://github.com/earendil-works/pi/pull/9441))
- Fixed the editor inserting an invisible character when kitty sent a functional key outside the keypad, such as F13-F35, a media key, or a modifier key (CSI-u codepoints 57344-63743) (ported from upstream [#11419](https://github.com/earendil-works/pi/issues/11419))
- `wrapTextWithAnsi()` keeps the codes of a space dropped at a wrap point on the wrapped line, so a style closed after a word that ends exactly at the width no longer runs into the right padding; strikethrough is closed at line end like underline; and styled whitespace wider than the width no longer leaves a line wider than the width (upstream [#10925](https://github.com/earendil-works/pi/issues/10925))
- Fixed the terminal progress clear sequence carrying a trailing `;` (`OSC 9;4;0;`), which some terminals reject, leaving the progress indicator active ([#7581](https://github.com/earendil-works/pi-mono/pull/7581))
- Fixed Markdown rendering raw terminal controls from model or extension text (title, clipboard, cursor, and screen-clear sequences, BEL, CR); they executed when written, and under `remote-agent-rs` an unmodeled sequence ends the session. SGR styling is kept
- Fixed editor state left stale by non-typing edits: Undo and the kill/yank keys now refresh an open autocomplete picker (Tab applied an outdated suggestion and corrupted the text), Ctrl+] no longer lands inside a paste marker, marker-like text inside a paste is submitted literally, an accepted Ctrl+R search can be undone to the draft, and Undo clears the paste-marker snap column
- Fixed closing an overlay after `stop()` hiding the terminal cursor, which left the shell with an invisible cursor ([#10026](https://github.com/earendil-works/pi-mono/issues/10026))
- Fixed terminal color scheme detection ignoring batched `CSI ? 997 ; n` reports delivered in one input chunk; the last report now wins ([#7538](https://github.com/earendil-works/pi-mono/issues/7538))
- Fixed visible tabs reaching the terminal unexpanded, where terminal tab stops could push a line past its computed width and wrap or misplace overlays; tabs inside OSC/APC payloads stay untouched ([#6697](https://github.com/earendil-works/pi-mono/pull/6697))
- Fixed `wrapTextWithAnsi` leaving CRLF and bare CR line endings in wrapped lines, which let a carriage return move the cursor to column 0 and overwrite rendered text ([#6764](https://github.com/earendil-works/pi-mono/pull/6764))
- Fixed `sliceByColumn` emitting style codes from before the slice after a reset at the slice start, which leaked color into the rest of the line, for example in the horizontally scrolled `/tree` view ([#10169](https://github.com/earendil-works/pi-mono/issues/10169))
- Fixed slash-command completion returning no suggestions after leading whitespace (for example ` /mod`), although the editor opens the command menu there and submitted text is trimmed ([#10218](https://github.com/earendil-works/pi-mono/issues/10218))
- Fixed deeply nested blockquotes (a long run of `>`) rendering exponentially many lines and crashing with `RangeError: Maximum call stack size exceeded` ([#11272](https://github.com/earendil-works/pi-mono/issues/11272))
- Fixed a Markdown component whose text renders no visible lines, such as only an HTML comment, returning `[""]` on the first render and `[]` from the cache afterwards, which changed its height between frames
- Fixed Markdown rendering without a blank line between a list and a directly following heading, code fence or blockquote
- Fixed `@` file completion scoped to a project subdirectory (such as `@packages/`) listing files that the project root `.gitignore` excludes
- Fixed underline continuing into the padding of a line that ends with a literal newline inside underlined text
- Fixed word wrap starting the next line with a space, or adding an empty line, when the wrap fell on a space right after a style change such as the end of bold text or a link
- Fixed `StdinBuffer` splitting an emoji outside the Basic Multilingual Plane into two surrogate halves, which also made Kitty duplicate suppression miss the raw copy so the emoji was typed twice.
- Fixed yanking a killed large-paste marker after a submit restoring a marker for cleared content, which a later paste then reused so the wrong text was submitted; kill-ring entries now keep the pasted text.
- Fixed the editor keeping a stale autocomplete picker open after Home, End, or word cursor moves, so Tab inserted a suggestion computed for the old cursor position (for example `/help /he`).
- Fixed the editor's backward character jump (Ctrl+Alt+]) staying on the current character when the cursor is at column 0 and that character matches.
- Fixed Backspace in the editor's character jump mode (Ctrl+]) being taken as the jump target: it now cancels the jump and deletes a character. Jump mode and the Ctrl+R history search reject DEL and C1 control characters, like `Input`.
- Fixed four `Markdown` rendering errors: a table with an empty column could exceed the width so its right borders wrapped onto their own lines; a list item that starts with a nested list (`- - child`) lost its own bullet; with `preserveOrderedListMarkers`, an empty ordered item (`8)`) was renumbered; and a streamed closing fence of an indented code block showed as an extra code line until the fence was complete
- Fixed `wrapTextWithAnsi` returning a line wider than the width when a single grapheme (a CJK character or emoji) is wider than the whole width. A two-cell grapheme is still omitted when the wrap width is one cell.
- Fixed the editor keeping DEL and C1 control characters from pasted text. The editor wrote them to the terminal, where a single-byte CSI (`\x9b`) runs as a control sequence and under `remote-agent-rs` can end the session.
- Fixed `matchesKey` matching a Kitty digit key by its base-layout key on remapped layouts, so `alt+2` reported on the physical `1` key also matched `alt+1`; digits are now authoritative like letters and symbols, as `parseKey` already did.
- Fixed rxvt Shift-modified keys such as `ESC [ 2 $` (Shift+Insert) swallowing the next typed character when both arrived in one stdin chunk.
- Fixed stdin splitting Linux console double-bracket keys such as `ESC [ [ 5 ~` (Page Up) into `ESC [ [`, `5`, and `~`.
- Fixed `Markdown` rendering lines wider than the render width when its horizontal padding fills a narrow viewport.
- Fixed wrapped Markdown table links leaking color into borders and neighboring cells, including tables inside blockquotes ([#8335](https://github.com/earendil-works/pi/issues/8335)).
- Fixed padded text exceeding narrow terminal widths ([#8252](https://github.com/earendil-works/pi/issues/8252)). Padded `Text` and `Markdown` can give up one cell of right margin when a visible two-cell character fits the viewport but not the one-cell content area.
- Fixed `Input.setValue()` to place the cursor at the end of prefilled single-line text, so typing appends to the value instead of inserting text at the old cursor position. The undo boundary is unchanged.
- Fixed path completion listing quoted directories (names with spaces) after files.
- Fixed `@` file autocomplete returning no results for queries containing regex metacharacters such as `[` or `(` ([#10972](https://github.com/earendil-works/pi/issues/10972))
- Fixed keybinding conflict detection missing the same key written with a different modifier order (`shift+ctrl+x`) or alias (`return`, `esc`); added `canonicalKeyId`.
- Fixed markdown tables ignoring GFM column alignment (`:---:`, `---:`); cells are now centered or right-aligned as declared.
- Fixed `truncateToWidth` leaving an OSC 8 hyperlink open over the ellipsis and padding when the cut falls inside a link.
- Fixed `TruncatedText` rendering lines wider than the render width when its horizontal padding fills the viewport.
- Fixed `SettingsList` with no items rendering `No settings available` wider than the render width.
- Fixed the `Image` placeholder shown on terminals without image support (`[Image: name [type] WxH]`) exceeding the render width, which made the TUI throw `Rendered line exceeds terminal width` in narrow terminals.
- Fixed blank or stale TUI output after same-size native dtach reattachment by repainting the visible viewport without clearing terminal scrollback.
- Fixed a history-replay loop when a live line (such as a running tool's elapsed timer) sat above the viewport: each tick cleared scrollback and replayed the whole transcript. Such changes now repaint from the viewport down and leave scrollback unchanged.
- Prevented global debug shortcuts from firing again for Kitty keyboard repeat and release events.
- Preserved terminal viewport and scrollback when content grows before following lines by using differential rendering instead of clearing the screen and scrollback. This avoids disruptive redraws in terminals such as Ghostty.
- Reset an upward-moving viewport when content shrinks after a tall temporary editor or selector closes, restoring bottom-anchored editor and footer rows (`root-compositor.test.ts`: "restores bottom anchoring after a tall editor replacement closes with Escape").
- Hide HTML comment-only tokens in the TUI Markdown renderer so literal HTML comments like `<!-- -->` are not rendered to the terminal. Non-comment HTML remains rendered as plain text. Added regression tests to cover comment hiding and plain-text behavior.
- Fixed `Editor` rendering lines wider than the terminal at widths of 3 columns or fewer, which made the TUI stop with a width error; the prompt prefix now yields its columns to the text and lines are clipped when no layout fits.
- Fixed the `Editor` bottom scroll indicator (`─── ↓ N more`) being wider than a narrow terminal (about 15 columns or less) when the editor had content below the visible area, which made the TUI stop with a width error; it is now truncated like the top indicator.
- Fixed `SelectList` with no items rendering `  No matching commands` wider than a narrow width (for example 22 columns at width 5), which made the TUI stop with a width error; the message is now truncated to the width.
- Fixed `KeybindingsManager.getDefinition()` throwing `Missing keybinding definition` for an id the manager has no definition for (introduced while enabling `noUncheckedIndexedAccess`); it returns `undefined` again, and its return type is now `KeybindingDefinition | undefined`.
- Fixed `+` key bindings, including modified Kitty and xterm sequences and typed `Key.plus` helpers.
- Fixed modified F1–F12 key bindings and parsing for legacy xterm and Kitty encodings.
- Fixed reverse history search Backspace deleting only part of an emoji or combining-character grapheme.
- Fixed vertical editor movement using string offsets instead of terminal-cell columns across wide or combining characters; a column inside a wide grapheme selects its start.
- Fixed `hideOverlay()` removing the newest overlay instead of the visually topmost one after `focus()` raised an older overlay, which left the focused overlay open and closed the one behind it.
- Fixed first-line text after ordered and unordered list markers in Markdown blockquotes losing the quote color. The markers retain their own color.
- Shift+Backspace and Shift+Delete now use the same configurable character deletion bindings as Backspace and Delete in both the main editor and single-line input fields.
- Fixed `wrapTextWithAnsi()` adding an extra blank row when an active style continues into a long word after a word that ends exactly at the wrap width.
- Fixed autocomplete showing an extra space before the description separator and clipping description text when a folded YAML `argument-hint` ends with a newline.
- Fixed bracketed paste in single-line `Input` to drop U+2028 LINE SEPARATOR and U+2029 PARAGRAPH SEPARATOR, like other newlines.
- Fixed ordinary file path completion inside parentheses or other wrappers to replace the rest of the path after the cursor without duplicating it.
- Fixed the `Markdown` renderer treating comment-like text inside quoted HTML tag attributes as comments and dropping visible text.

## [0.80.3] - 2026-06-30

### Added

- Added editor APIs for loading and reading prompt history.
- Added an opt-in Markdown renderer option to preserve source backslash escapes for transcript rendering ([#6105](https://github.com/earendil-works/pi/issues/6105)).

### Changed

- Added `Ctrl+J` as a default newline keybinding alongside `Shift+Enter`.

### Fixed

- Fixed `Ctrl+R` in the editor to open reverse prompt history search.

## [0.80.2] - 2026-06-23

## [0.80.1] - 2026-06-23

## [0.80.0] - 2026-06-23

## [0.79.10] - 2026-06-22

## [0.79.9] - 2026-06-20

### Fixed

- Fixed Markdown streaming code fence rendering so partial closing fences no longer make code blocks shrink or flicker while content streams ([#5846](https://github.com/earendil-works/pi/pull/5846) by [@xl0](https://github.com/xl0)).

## [0.79.8] - 2026-06-19

## [0.79.7] - 2026-06-18

### Added

- Added terminal color-scheme query and notification support for light/dark appearance detection (`TUI.queryTerminalColorScheme()`, `TUI.onTerminalColorSchemeChange()`, and `TUI.setTerminalColorSchemeNotifications()`) ([#5874](https://github.com/earendil-works/pi/pull/5874)).
- Added Warp terminal detection for Kitty graphics inline image support ([#5841](https://github.com/earendil-works/pi/pull/5841) by [@dodiego](https://github.com/dodiego)).
- Exported `sliceByColumn` for ANSI-aware horizontal column slicing.

## [0.79.6] - 2026-06-16

## [0.79.5] - 2026-06-16

### Changed

- Updated Markdown parsing to `marked` 18.0.5.

### Fixed

- Fixed editor Cursor Up handling so non-empty drafts jump to the start of the line before browsing input history ([#5789](https://github.com/earendil-works/pi/pull/5789) by [@4h9fbZ](https://github.com/4h9fbZ)).

## [0.79.4] - 2026-06-15

### Added

- Added terminal background color query support for OSC 11 replies ([#5385](https://github.com/earendil-works/pi/pull/5385) by [@vegarsti](https://github.com/vegarsti)).

### Fixed

- Fixed overlay compositing over CJK wide characters so borders stay aligned when an overlay starts inside a full-width cell ([#5297](https://github.com/earendil-works/pi/issues/5297)).
- Fixed WezTerm inline Kitty image rendering during full redraw fallbacks so image padding rows are reserved before the placement is drawn without regressing tall-image placement ([#5618](https://github.com/earendil-works/pi/issues/5618), [#4415](https://github.com/earendil-works/pi/issues/4415)).

## [0.79.3] - 2026-06-13

## [0.79.2] - 2026-06-12

### Fixed

- Fixed Markdown source list marker preservation to include unordered markers, so standalone `+` user messages no longer render as `-` ([#5657](https://github.com/earendil-works/pi/issues/5657)).
- Fixed slash-separated fuzzy queries so provider/model completions remain matchable after insertion.
- Fixed WezTerm inline Kitty image rendering so reserved row clears do not erase all but the top strip of tool image previews ([#5618](https://github.com/earendil-works/pi/issues/5618)).
- Fixed editor wrapping for CJK text to break at character boundaries instead of leaving large trailing gaps ([#5585](https://github.com/earendil-works/pi/pull/5585) by [@haoqixu](https://github.com/haoqixu)).
- Fixed loose Markdown list rendering to preserve blank-line separation between list items ([#5562](https://github.com/earendil-works/pi/pull/5562) by [@Perlence](https://github.com/Perlence)).

## [0.79.1] - 2026-06-09

### Added

- Added `AutocompleteProvider.triggerCharacters` so editor autocomplete can naturally trigger on provider-defined token prefixes ([#4703](https://github.com/earendil-works/pi/issues/4703)).

### Fixed

- Fixed IME hardware cursor positioning while slash-command autocomplete is visible ([#5283](https://github.com/earendil-works/pi/pull/5283) by [@smoosex](https://github.com/smoosex)).
- Fixed prompt history navigation to restore the current draft when returning from history browsing ([#5494](https://github.com/earendil-works/pi/issues/5494)).
- Fixed wrapping for mixed Latin and CJK text so unspaced CJK runs can break at grapheme boundaries without leaving large trailing gaps ([#5495](https://github.com/earendil-works/pi/issues/5495)).

## [0.79.0] - 2026-06-08

### Fixed

- Fixed prompt history navigation to place the cursor at the start when browsing upward and at the end when browsing downward, so repeated Up/Down traverses multiline prompts immediately ([#5454](https://github.com/earendil-works/pi/issues/5454)).
- Fixed intermittent Shift+Enter handling by making Kitty keyboard protocol fallback response-driven instead of timeout-driven ([#5188](https://github.com/earendil-works/pi/issues/5188)).
- Fixed TUI rendering to clear stale lines when content shrinks to zero.
- Fixed autocomplete suggestions to re-query after editor cursor movement ([#5499](https://github.com/earendil-works/pi/pull/5499) by [@Roman-Galeev](https://github.com/Roman-Galeev)).

## [0.78.1] - 2026-06-04

### Fixed

- Fixed overlay focus restoration so non-capturing overlays remain interactive after UI rerenders and explicit focus release ([#5235](https://github.com/earendil-works/pi/pull/5235) by [@nicobailon](https://github.com/nicobailon)).
- Fixed tab width accounting in column slicing and overlay compositing so tab-containing output cannot exceed the terminal width ([#5218](https://github.com/earendil-works/pi/issues/5218)).

## [0.78.0] - 2026-05-29

### Fixed

- Fixed ANSI text wrapping to avoid stack overflows on very long wrapped lines ([#5185](https://github.com/earendil-works/pi-mono/issues/5185)).
- Clarified the IME hardware cursor docs to state that cursor visibility remains opt-in ([#5200](https://github.com/earendil-works/pi-mono/issues/5200)).
- Fixed OSC 8 hyperlinks to pass through tmux when the client supports them ([#5189](https://github.com/earendil-works/pi-mono/pull/5189) by [@mpazik](https://github.com/mpazik)).

## [0.77.0] - 2026-05-28

### Fixed

- Fixed keyboard protocol negotiation to ignore mismatched or delayed terminal responses, avoiding false Kitty keyboard protocol detection ([#5091](https://github.com/earendil-works/pi/pull/5091) by [@mitsuhiko](https://github.com/mitsuhiko)).

## [0.76.0] - 2026-05-27

### Added

- Added an opt-in Markdown renderer option to preserve source ordered-list markers for transcript rendering ([#5013](https://github.com/earendil-works/pi/issues/5013)).

### Fixed

- Fixed `Shift+Enter` in Apple Terminal by detecting local macOS modifier state when Terminal.app sends plain Return.
- Fixed Windows Terminal capability detection to enable OSC 8 hyperlinks, preserving clickable long URLs across wrapped lines ([#4923](https://github.com/earendil-works/pi/issues/4923)).
- Fixed JetBrains terminal capability detection to enable truecolor while disabling unsupported OSC 8 hyperlinks ([#5037](https://github.com/earendil-works/pi-mono/pull/5037) by [@Perlence](https://github.com/Perlence)).
- Fixed editor and input word navigation/deletion to use Unicode word boundaries while preserving ASCII punctuation boundaries ([#5022](https://github.com/earendil-works/pi-mono/pull/5022) by [@haoqixu](https://github.com/haoqixu), [#5067](https://github.com/earendil-works/pi-mono/pull/5067) by [@haoqixu](https://github.com/haoqixu), [#5068](https://github.com/earendil-works/pi-mono/pull/5068) by [@haoqixu](https://github.com/haoqixu)).

## [0.75.5] - 2026-05-23

### Changed

- Replaced the optional `koffi` dependency for Windows VT input with a tiny vendored native helper, reducing install size while preserving Shift+Tab handling ([#4480](https://github.com/earendil-works/pi/issues/4480)).

## [0.75.4] - 2026-05-20

### Changed

- Removed the package-level development watch script now that the root TypeScript check validates strip-only-compatible sources.

### Fixed

- Fixed loader initialization so indicator startup cannot run before frames are initialized.
- Fixed truecolor capability detection to align terminal image rendering with the interactive theme detector.

## [0.75.3] - 2026-05-18

## [0.75.2] - 2026-05-18

## [0.75.1] - 2026-05-18

## [0.75.0] - 2026-05-17

### Breaking Changes

- Raised the minimum supported Node.js version to 22.19.0.

## [0.74.1] - 2026-05-16

### Added

- Added markdown list-item wrapping that preserves indentation for wrapped continuation lines ([#4327](https://github.com/earendil-works/pi-mono/pull/4327) by [@Perlence](https://github.com/Perlence)).

### Fixed

- Fixed markdown task-list checkbox rendering ([#4379](https://github.com/earendil-works/pi-mono/pull/4379) by [@Perlence](https://github.com/Perlence)).
- Fixed markdown rendering robustness for very large markdown files ([#4463](https://github.com/earendil-works/pi-mono/pull/4463) by [@ndanielherrera](https://github.com/ndanielherrera)).
- Fixed Kitty image placement when the viewport is shorter than the rendered image ([#4461](https://github.com/earendil-works/pi-mono/pull/4461) by [@xu0o0](https://github.com/xu0o0)).
- Fixed WezTerm Kitty keyboard protocol edge cases so escape handling remains correct ([#4482](https://github.com/earendil-works/pi-mono/pull/4482) by [@Felixoid](https://github.com/Felixoid)).
- Fixed inline image rendering to cap portrait images by height instead of always scaling them to the configured maximum width.

## [0.74.0] - 2026-05-07

## [0.73.1] - 2026-05-07

### Fixed

- Fixed wrapped OSC 8 hyperlinks to preserve BEL terminators so OAuth login URLs remain clickable on every wrapped line.
- Fixed Kitty inline image redraws to stay within TUI-owned terminal regions and avoid writing below the active viewport.
- Fixed Kitty inline image rendering by letting the terminal allocate image ids and bounding parsed image ids to valid values.
- Fixed inline image capability detection to disable inline images in cmux terminals.

## [0.73.0] - 2026-05-04

### Fixed

- Fixed fuzzy ranking to prioritize exact matches in selector and autocomplete results.

## [0.72.1] - 2026-05-02

## [0.72.0] - 2026-05-01

## [0.71.1] - 2026-05-01

## [0.71.0] - 2026-04-30

### Fixed

- Fixed `ProcessTerminal` to fall back to `COLUMNS` and `LINES` before defaulting to 80x24 dimensions ([#4004](https://github.com/badlogic/pi-mono/issues/4004))
- Fixed editor rendering artifacts for Thai Sara Am and Lao AM vowel characters ([#3904](https://github.com/badlogic/pi-mono/issues/3904))

## [0.70.6] - 2026-04-28

## [0.70.5] - 2026-04-27

## [0.70.4] - 2026-04-27

## [0.70.3] - 2026-04-27

### Fixed

- Fixed duplicate printable characters from Kitty keyboard protocol CSI-u plus raw character input on layouts such as Italian ([#3780](https://github.com/badlogic/pi-mono/issues/3780))

## [0.70.2] - 2026-04-24

## [0.70.1] - 2026-04-24

### Fixed

- Fixed CSI-u Ctrl+letter decoding inside bracketed paste, so pasted modified-key escape sequences no longer become literal editor text ([#3623](https://github.com/badlogic/pi-mono/pull/3623) by [@Exrun94](https://github.com/Exrun94))

## [0.70.0] - 2026-04-23

### Fixed

- Kept OSC 9;4 terminal progress alive with periodic updates so Ghostty does not clear the indicator during long-running agent work ([#3610](https://github.com/badlogic/pi-mono/issues/3610))

## [0.69.0] - 2026-04-22

### Added

- Added `setProgress(active: boolean)` to the `Terminal` interface for OSC 9;4 progress indicator support
- Added generic stacked autocomplete support for extension wrappers via `AutocompleteProvider.shouldTriggerFileCompletion?()` and `#` as a natural autocomplete trigger alongside `@` ([#2983](https://github.com/badlogic/pi-mono/issues/2983))

## [0.68.1] - 2026-04-22

### Fixed

- Fixed `@` autocomplete fuzzy search to follow symlinked directories and include symlinked paths in results ([#3507](https://github.com/badlogic/pi-mono/issues/3507))

## [0.68.0] - 2026-04-20

### Added

- Added `LoaderIndicatorOptions` and `Loader.setIndicator()` support for custom loader frames and animation intervals, allowing TUI consumers to use animated, static, or hidden loader indicators ([#3413](https://github.com/badlogic/pi-mono/issues/3413))

### Fixed

- Fixed `@` autocomplete fuzzy search to stop matching against the full base path for plain queries, so worktree or cwd paths containing the query text no longer crowd out real results such as `@plan` suggestions ([#2778](https://github.com/badlogic/pi-mono/issues/2778))
- Fixed xterm `modifyOtherKeys` printable input so shifted uppercase letters insert correctly in the editor and shifted letter bindings parse and match consistently ([#3436](https://github.com/badlogic/pi-mono/issues/3436))

## [0.67.68] - 2026-04-17

## [0.67.67] - 2026-04-17

## [0.67.6] - 2026-04-16

### Added

- Added OSC 8 hyperlink rendering for markdown links when the terminal advertises support. Introduces a public `hyperlink(text, url)` helper and a `setCapabilities()` test override in `packages/tui` ([#3248](https://github.com/badlogic/pi-mono/pull/3248) by [@ofa1](https://github.com/ofa1)).
- Added `argumentHint` to `SlashCommand` interface, displayed before the description in the autocomplete dropdown ([#2780](https://github.com/badlogic/pi-mono/pull/2780) by [@andresvi94](https://github.com/andresvi94))

### Changed

- Tightened `detectCapabilities()` to default `hyperlinks: false` for unknown terminals and to force `hyperlinks: false` under tmux/screen (including nested sessions where the outer terminal would otherwise advertise OSC 8). Prevents markdown link URLs from disappearing on terminals that silently swallow OSC 8 sequences ([#3248](https://github.com/badlogic/pi-mono/pull/3248)).

## [0.67.5] - 2026-04-16

### Fixed

- Fixed Zellij `Shift+Enter` regressions by reverting the Zellij-specific Kitty keyboard query bypass and restoring the previous keyboard negotiation behavior ([#3259](https://github.com/badlogic/pi-mono/issues/3259))

## [0.67.4] - 2026-04-16

### Fixed

- Fixed markdown strikethrough parsing to require strict double-tilde delimiters (`~~text~~`) with non-whitespace boundaries, preventing accidental strikethrough from loose tilde usage.

## [0.67.2] - 2026-04-14

### Added

- Added full helper support for Kitty `super`-modified shortcuts, including combinations such as `super+k`, `super+enter`, and `ctrl+super+k` ([#2979](https://github.com/badlogic/pi-mono/issues/2979))

### Fixed

- Fixed Ctrl+Alt letter key matching in tmux by falling through from legacy ESC-prefixed handling to CSI-u and xterm `modifyOtherKeys` parsing when the legacy form does not match ([#2989](https://github.com/badlogic/pi-mono/pull/2989) by [@kaofelix](https://github.com/kaofelix))

## [0.67.1] - 2026-04-13

## [0.67.0] - 2026-04-13

### Fixed

- Fixed `Container.render()` stack overflow on long sessions by replacing `Array.push(...spread)` with a loop-based push, preventing `RangeError: Maximum call stack size exceeded` when child output exceeds the V8 call stack argument limit ([#2651](https://github.com/badlogic/pi-mono/issues/2651))
- Fixed editor sticky-column tracking around paste markers so vertical cursor navigation restores the column from before the cursor entered a paste marker instead of jumping inside or past pasted content ([#3092](https://github.com/badlogic/pi-mono/pull/3092) by [@Perlence](https://github.com/Perlence))
- Fixed TUI test suite failures caused by render throttle scheduling: added `VirtualTerminal.waitForRender()` helper that waits for the 16ms throttled render pipeline to settle before asserting viewport state ([#3076](https://github.com/badlogic/pi-mono/pull/3076) by [@aliou](https://github.com/aliou))

## [0.66.1] - 2026-04-08

## [0.66.0] - 2026-04-08

## [0.65.2] - 2026-04-06

### Fixed

- Fixed render scheduling under heavy streaming output by coalescing `requestRender()` calls to a 16ms frame budget while preserving immediate `requestRender(true)` behavior.

## [0.65.1] - 2026-04-05

## [0.65.0] - 2026-04-03

### Fixed

- Fixed markdown H1 headings ending with inline code from leaking underline styling into trailing line padding
- Fixed slash-command argument autocomplete to await async `getArgumentCompletions()` results and ignore invalid return values, preventing crashes when extension commands provide asynchronous completions ([#2719](https://github.com/badlogic/pi-mono/issues/2719))
- Fixed non-capturing overlay padding from inflating scrollback and corrupting the viewport on terminal widen ([#2758](https://github.com/badlogic/pi-mono/pull/2758) by [@dotBeeps](https://github.com/dotBeeps))

## [0.64.0] - 2026-03-29

### Fixed

- Fixed TUI cell size response handling to consume only exact `CSI 6 ; height ; width t` replies, so bare `Escape` is no longer swallowed while waiting for terminal image metadata ([#2661](https://github.com/badlogic/pi-mono/issues/2661))
- Fixed Kitty keyboard protocol keypad functional keys to normalize to logical digits, symbols, and navigation keys, so numpad input in terminals such as iTerm2 no longer inserts Private Use Area gibberish or gets ignored ([#2650](https://github.com/badlogic/pi-mono/issues/2650))

## [0.63.2] - 2026-03-29

## [0.63.1] - 2026-03-27

## [0.63.0] - 2026-03-27

### Added

- Added support for `PI_TUI_WRITE_LOG` directory paths, creating a unique log file (`tui-<timestamp>-<pid>.log`) per instance for easier debugging of multiple pi sessions ([#2508](https://github.com/badlogic/pi-mono/pull/2508) by [@mrexodia](https://github.com/mrexodia))

### Fixed

- Fixed blockquote text color breaking after inline links (and other inline elements) due to missing style restoration prefix
- Fixed slash-command Tab completion from immediately chaining into argument autocomplete after completing the command name, restoring flows like `/model` that submit into a selector dialog ([#2577](https://github.com/badlogic/pi-mono/issues/2577))
- Fixed stale content and incorrect viewport tracking after TUI content shrinks or transient components inflate the working area ([#2126](https://github.com/badlogic/pi-mono/pull/2126) by [@Perlence](https://github.com/Perlence))
- Fixed `@` autocomplete to debounce editor-triggered searches, cancel in-flight `fd` lookups cleanly, and keep suggestions visible while results refresh ([#1278](https://github.com/badlogic/pi-mono/issues/1278))


## [0.62.0] - 2026-03-23

### Fixed

- Fixed `truncateToWidth()` to stream truncation for very large strings, keep contiguous prefixes, and always terminate truncated SGR styling safely ([#2447](https://github.com/badlogic/pi-mono/issues/2447))
- Fixed markdown heading styling being lost after inline code spans within headings

## [0.61.1] - 2026-03-20

### Fixed

- Fixed shared keybinding resolution to stop user overrides from evicting unrelated default shortcuts such as selector confirm and editor cursor keys ([#2455](https://github.com/badlogic/pi-mono/issues/2455))
- Fixed Termux software keyboard height changes from forcing full-screen redraws and replaying TUI history on every toggle ([#2467](https://github.com/badlogic/pi-mono/issues/2467))

## [0.61.0] - 2026-03-20

### Breaking Changes

- Replaced the editor-only keybinding store with a single global keybindings manager in `@mariozechner/pi-tui`. TUI keybinding ids are now namespaced: `cursorUp` -> `tui.editor.cursorUp`, `cursorDown` -> `tui.editor.cursorDown`, `cursorLeft` -> `tui.editor.cursorLeft`, `cursorRight` -> `tui.editor.cursorRight`, `cursorWordLeft` -> `tui.editor.cursorWordLeft`, `cursorWordRight` -> `tui.editor.cursorWordRight`, `cursorLineStart` -> `tui.editor.cursorLineStart`, `cursorLineEnd` -> `tui.editor.cursorLineEnd`, `jumpForward` -> `tui.editor.jumpForward`, `jumpBackward` -> `tui.editor.jumpBackward`, `pageUp` -> `tui.editor.pageUp`, `pageDown` -> `tui.editor.pageDown`, `deleteCharBackward` -> `tui.editor.deleteCharBackward`, `deleteCharForward` -> `tui.editor.deleteCharForward`, `deleteWordBackward` -> `tui.editor.deleteWordBackward`, `deleteWordForward` -> `tui.editor.deleteWordForward`, `deleteToLineStart` -> `tui.editor.deleteToLineStart`, `deleteToLineEnd` -> `tui.editor.deleteToLineEnd`, `yank` -> `tui.editor.yank`, `yankPop` -> `tui.editor.yankPop`, `undo` -> `tui.editor.undo`, `newLine` -> `tui.input.newLine`, `submit` -> `tui.input.submit`, `tab` -> `tui.input.tab`, `copy` -> `tui.input.copy`, `selectUp` -> `tui.select.up`, `selectDown` -> `tui.select.down`, `selectPageUp` -> `tui.select.pageUp`, `selectPageDown` -> `tui.select.pageDown`, `selectConfirm` -> `tui.select.confirm`, `selectCancel` -> `tui.select.cancel`. `keybindings.json` stays backward compatible because each keybinding definition maps the new internal id back to the existing public config key. Apps extend `interface Keybindings` via declaration merging, create one manager with both TUI and app definitions, then install it with `setKeybindings(...)` ([#2391](https://github.com/badlogic/pi-mono/issues/2391))

### Fixed

- Fixed user-defined keybindings to shadow conflicting default bindings across the shared registry, so app-level defaults no longer stay active when the same key is explicitly reassigned ([#2391](https://github.com/badlogic/pi-mono/issues/2391))

## [0.60.0] - 2026-03-18

### Fixed

- Fixed tmux xterm `modifyOtherKeys` matching for `Backspace`, `Escape`, and `Space`, and resolved raw `\x08` backspace ambiguity by treating Windows Terminal sessions differently from legacy terminals ([#2293](https://github.com/badlogic/pi-mono/issues/2293))

## [0.59.0] - 2026-03-17

## [0.58.4] - 2026-03-16

## [0.58.3] - 2026-03-15

## [0.58.2] - 2026-03-15

### Added

- Added configurable `SelectList` primary column sizing via `SelectListLayoutOptions`, including custom primary-label truncation hooks ([#2154](https://github.com/badlogic/pi-mono/pull/2154) by [@markusylisiurunen](https://github.com/markusylisiurunen))

### Fixed

- Fixed stale scrollback remaining after full-screen redraws such as session switches by clearing the screen before wiping scrollback ([#2155](https://github.com/badlogic/pi-mono/pull/2155) by [@Perlence](https://github.com/Perlence))
- Fixed trailing blank lines after markdown block elements when they are followed immediately by the next block or end of document ([#2152](https://github.com/badlogic/pi-mono/pull/2152) by [@markusylisiurunen](https://github.com/markusylisiurunen))

## [0.58.1] - 2026-03-14

### Fixed

- Fixed Windows shell and path handling in autocomplete to properly handle drive letters and mixed path separators
- Fixed editor paste to preserve literal content instead of normalizing newlines, preventing content corruption for text with embedded escape sequences ([#2064](https://github.com/badlogic/pi-mono/issues/2064))
- Fixed tab completion to preserve `./` prefix when completing relative paths ([#2087](https://github.com/badlogic/pi-mono/issues/2087))
- Fixed `ctrl+backspace` being indistinguishable from plain `backspace` on Windows Terminal. `0x08` is now recognized as `ctrl+backspace` instead of `backspace`, making `ctrl+backspace` bindable on terminals where it produces a distinct byte ([#2139](https://github.com/badlogic/pi-mono/issues/2139))

## [0.58.0] - 2026-03-14

### Added

- Added paste marker atomic segment handling in editor, treating paste markers as indivisible units during word wrapping and cursor navigation ([#2111](https://github.com/badlogic/pi-mono/pull/2111) by [@haoqixu](https://github.com/haoqixu))

### Fixed

- Fixed `Input` horizontal scrolling for wide Unicode text (CJK, fullwidth characters) to use visual column width and strict slice boundaries, preventing rendered line overflow and TUI crashes ([#1982](https://github.com/badlogic/pi-mono/issues/1982))
- Fixed xterm `modifyOtherKeys` handling for `Tab` in `matchesKey()`, restoring `shift+tab` and other modified Tab bindings in tmux when `extended-keys-format` is left at the default `xterm`
- Fixed editor scroll indicator rendering crash in narrow terminal widths ([#2103](https://github.com/badlogic/pi-mono/pull/2103) by [@haoqixu](https://github.com/haoqixu))
- Fixed tab characters in editor `setText()` and input paths not being normalized to spaces ([#2027](https://github.com/badlogic/pi-mono/pull/2027) by [@haoqixu](https://github.com/haoqixu))
- Fixed `wordWrapLine` overflow when wide characters (CJK, fullwidth) fall exactly at the wrap boundary ([#2082](https://github.com/badlogic/pi-mono/pull/2082) by [@haoqixu](https://github.com/haoqixu))
- Fixed tab characters in `Input` paste not being normalized to spaces ([#1975](https://github.com/badlogic/pi-mono/pull/1975) by [@haoqixu](https://github.com/haoqixu))

## [0.57.1] - 2026-03-07

### Added

- Added `treeFoldOrUp` and `treeUnfoldOrDown` editor actions with default bindings for `Ctrl+←`/`Ctrl+→` and `Alt+←`/`Alt+→` ([#1724](https://github.com/badlogic/pi-mono/pull/1724) by [@Perlence](https://github.com/Perlence))
- Added digit keys (`0-9`) to the keybinding system, including Kitty CSI-u and xterm `modifyOtherKeys` support for bindings like `ctrl+1` ([#1905](https://github.com/badlogic/pi-mono/issues/1905))

### Fixed

- Fixed autocomplete selection ignoring typed text: highlight now follows the first prefix match as the user types, and exact matches are always selected on Enter ([#1931](https://github.com/badlogic/pi-mono/pull/1931) by [@aliou](https://github.com/aliou))
- Fixed xterm `modifyOtherKeys` parsing in `matchesKey()` and `parseKey()`, restoring Ctrl-based keybindings and modified Enter keys in tmux when `extended-keys-format` is left at the default `xterm` ([#1872](https://github.com/badlogic/pi-mono/issues/1872))
- Fixed slash-command Tab completion to immediately open argument completions when available ([#1481](https://github.com/badlogic/pi-mono/pull/1481) by [@barapa](https://github.com/barapa))

## [0.57.0] - 2026-03-07

### Added

- Added non-capturing overlays via `OverlayOptions.nonCapturing` and new `OverlayHandle` methods: `focus()`, `unfocus()`, and `isFocused()` for programmatic overlay focus control ([#1916](https://github.com/badlogic/pi-mono/pull/1916) by [@nicobailon](https://github.com/nicobailon))

### Changed

- Overlay compositing order now uses focus order so focused overlays render on top while preserving stack semantics for show/hide behavior ([#1916](https://github.com/badlogic/pi-mono/pull/1916) by [@nicobailon](https://github.com/nicobailon))

### Fixed

- Fixed automatic focus restoration to skip non-capturing overlays and fixed `hideOverlay()` to only reassign focus when the popped overlay had focus ([#1916](https://github.com/badlogic/pi-mono/pull/1916) by [@nicobailon](https://github.com/nicobailon))

## [0.56.3] - 2026-03-06

### Added

- Added xterm modifyOtherKeys mode 2 fallback when Kitty keyboard protocol is not available, enabling modified enter keys (Shift+Enter, Ctrl+Enter) inside tmux ([#1872](https://github.com/badlogic/pi-mono/issues/1872))

## [0.56.2] - 2026-03-05

### Added

- Exported `decodeKittyPrintable()` from `keys.ts` for decoding Kitty CSI-u sequences into printable characters

### Fixed

- Fixed `Input` component not accepting typed characters when Kitty keyboard protocol is active (e.g., VS Code 1.110+), causing model selector filter to ignore keystrokes ([#1857](https://github.com/badlogic/pi-mono/issues/1857))
- Fixed editor/footer visibility drift during terminal resize by forcing full redraws when terminal width or height changes ([#1844](https://github.com/badlogic/pi-mono/pull/1844) by [@ghoulr](https://github.com/ghoulr)).

## [0.56.1] - 2026-03-05

### Fixed

- Fixed markdown blockquote rendering to isolate blockquote styling from default text style, preventing style leakage.

## [0.56.0] - 2026-03-04

### Fixed

- Fixed TUI width calculation for regional indicator symbols (e.g. partial flag sequences like `🇨` during streaming) to prevent wrap drift and stale character artifacts in differential rendering.
- Fixed Kitty CSI-u handling to ignore unsupported modifiers so modifier-only events do not insert stray printable characters ([#1807](https://github.com/badlogic/pi-mono/issues/1807))
- Fixed single-line paste performance by inserting pasted text atomically instead of character-by-character, preventing repeated `@` autocomplete scans during paste ([#1812](https://github.com/badlogic/pi-mono/issues/1812))
- Fixed `visibleWidth()` to ignore generic OSC escape sequences (including OSC 133 semantic prompt markers), preventing width drift when terminals emit semantic zone markers ([#1805](https://github.com/badlogic/pi-mono/issues/1805))
- Fixed markdown blockquotes dropping nested list content by rendering blockquote children as block-level tokens ([#1787](https://github.com/badlogic/pi-mono/issues/1787))

## [0.55.4] - 2026-03-02

## [0.55.3] - 2026-02-27

## [0.55.2] - 2026-02-27

## [0.55.1] - 2026-02-26

### Fixed

- Fixed Windows VT input initialization in ESM by loading `koffi` via `createRequire`, restoring VT input mode while keeping `koffi` externalized from compiled binaries ([#1627](https://github.com/badlogic/pi-mono/pull/1627) by [@kaste](https://github.com/kaste))

## [0.55.0] - 2026-02-24

## [0.54.2] - 2026-02-23

## [0.54.1] - 2026-02-22

### Fixed

- Changed koffi import from top-level to dynamic require in `enableWindowsVTInput()` to prevent bun from embedding all 18 platform `.node` files (~74MB) into every compiled binary. Koffi is only needed on Windows.

## [0.54.0] - 2026-02-19

## [0.53.1] - 2026-02-19

## [0.53.0] - 2026-02-17

## [0.52.12] - 2026-02-13

## [0.52.11] - 2026-02-13

## [0.52.10] - 2026-02-12

### Added

- Added terminal input listeners in `TUI` (`addInputListener` and `removeInputListener`) to let callers intercept, transform, or consume raw input before component handling.

### Fixed

- Fixed `@` autocomplete fuzzy matching to score against path segments and prefixes, reducing irrelevant matches for nested paths ([#1423](https://github.com/badlogic/pi-mono/issues/1423))

## [0.52.9] - 2026-02-08

## [0.52.8] - 2026-02-07

### Added

- Added `pasteToEditor` to `EditorComponent` API for programmatic paste support ([#1351](https://github.com/badlogic/pi-mono/pull/1351) by [@kaofelix](https://github.com/kaofelix))
- Added kill ring (ctrl+k/ctrl+y/alt+y) and undo (ctrl+z) support to the Input component ([#1373](https://github.com/badlogic/pi-mono/pull/1373) by [@Perlence](https://github.com/Perlence))

## [0.52.7] - 2026-02-06

## [0.52.6] - 2026-02-05

## [0.52.5] - 2026-02-05

## [0.52.4] - 2026-02-05

## [0.52.3] - 2026-02-05

## [0.52.2] - 2026-02-05

## [0.52.1] - 2026-02-05

## [0.52.0] - 2026-02-05

## [0.51.6] - 2026-02-04

### Changed

- Slash command menu now triggers on the first line even when other lines have content, allowing commands to be prepended to existing text ([#1227](https://github.com/badlogic/pi-mono/pull/1227) by [@aliou](https://github.com/aliou))

### Fixed

- Fixed `/settings` crashing in narrow terminals by handling small widths in the settings list ([#1246](https://github.com/badlogic/pi-mono/pull/1246) by [@haoqixu](https://github.com/haoqixu))

## [0.51.5] - 2026-02-04

## [0.51.4] - 2026-02-03

### Fixed

- Fixed input scrolling to avoid splitting emoji sequences ([#1228](https://github.com/badlogic/pi-mono/pull/1228) by [@haoqixu](https://github.com/haoqixu))

## [0.51.3] - 2026-02-03

## [0.51.2] - 2026-02-03

### Added

- Added `Terminal.drainInput()` to drain stdin before exit (prevents Kitty key release events leaking over slow SSH)

### Fixed

- Fixed Kitty key release events leaking to parent shell over slow SSH connections by draining stdin for up to 1s ([#1204](https://github.com/badlogic/pi-mono/issues/1204))
- Fixed legacy newline handling in the editor to preserve previous newline behavior
- Fixed @ autocomplete to include hidden paths
- Fixed submit fallback to honor configured keybindings

## [0.51.1] - 2026-02-02

### Added

- Added `PI_DEBUG_REDRAW=1` env var for debugging full redraws (logs triggers to `~/.pi/agent/pi-debug.log`)

### Changed

- Terminal height changes no longer trigger full redraws, reducing flicker on resize
- `clearOnShrink` now defaults to `false` (use `PI_CLEAR_ON_SHRINK=1` or `setClearOnShrink(true)` to enable)

### Fixed

- Fixed emoji cursor positioning in Input component ([#1183](https://github.com/badlogic/pi-mono/pull/1183) by [@haoqixu](https://github.com/haoqixu))

- Fixed unnecessary full redraws when appending many lines after content had previously shrunk (viewport check now uses actual previous content size instead of stale maximum)
- Fixed Ctrl+D exit closing the parent SSH session due to stdin buffer race condition ([#1185](https://github.com/badlogic/pi-mono/issues/1185))

## [0.51.0] - 2026-02-01

## [0.50.9] - 2026-02-01

## [0.50.8] - 2026-02-01

### Added

- Added sticky column tracking for vertical cursor navigation so the editor restores the preferred column when moving across short lines. ([#1120](https://github.com/badlogic/pi-mono/pull/1120) by [@Perlence](https://github.com/Perlence))

### Fixed

- Fixed Kitty keyboard protocol base layout fallback so non-QWERTY layouts do not trigger wrong shortcuts ([#1096](https://github.com/badlogic/pi-mono/pull/1096) by [@rytswd](https://github.com/rytswd))

## [0.50.7] - 2026-01-31

## [0.50.6] - 2026-01-30

### Changed

- Optimized `isImageLine()` with `startsWith` short-circuit for faster image line detection

### Fixed

- Fixed empty rows appearing below footer when content shrinks (e.g., closing `/tree`, clearing multi-line editor) ([#1095](https://github.com/badlogic/pi-mono/pull/1095) by [@marckrenn](https://github.com/marckrenn))
- Fixed terminal cursor remaining hidden after exiting TUI via `stop()` when a render was pending ([#1099](https://github.com/badlogic/pi-mono/pull/1099) by [@haoqixu](https://github.com/haoqixu))

## [0.50.5] - 2026-01-30

### Fixed

- Fixed `isImageLine()` to check for image escape sequences anywhere in a line, not just at the start. This prevents TUI crashes when rendering lines containing image data. ([#1091](https://github.com/badlogic/pi-mono/pull/1091) by [@zedrdave](https://github.com/zedrdave))

## [0.50.4] - 2026-01-30

### Added

- Added Ctrl+B and Ctrl+F as alternative keybindings for cursor word left/right navigation ([#1053](https://github.com/badlogic/pi-mono/pull/1053) by [@ninlds](https://github.com/ninlds))
- Added character jump navigation: Ctrl+] jumps forward to next character, Ctrl+Alt+] jumps backward ([#1074](https://github.com/badlogic/pi-mono/pull/1074) by [@Perlence](https://github.com/Perlence))
- Editor now jumps to line start when pressing Up at first visual line, and line end when pressing Down at last visual line ([#1050](https://github.com/badlogic/pi-mono/pull/1050) by [@4h9fbZ](https://github.com/4h9fbZ))

### Changed

- Optimized image line detection and box rendering cache for better performance ([#1084](https://github.com/badlogic/pi-mono/pull/1084) by [@can1357](https://github.com/can1357))

### Fixed

- Fixed autocomplete for paths with spaces by supporting quoted path tokens ([#1077](https://github.com/badlogic/pi-mono/issues/1077))
- Fixed quoted path completions to avoid duplicating closing quotes during autocomplete ([#1077](https://github.com/badlogic/pi-mono/issues/1077))

## [0.50.3] - 2026-01-29

## [0.50.2] - 2026-01-29

### Added

- Added `autocompleteMaxVisible` option to `EditorOptions` with getter/setter methods for configurable autocomplete dropdown height ([#972](https://github.com/badlogic/pi-mono/pull/972) by [@masonc15](https://github.com/masonc15))
- Added `alt+b` and `alt+f` as alternative keybindings for word navigation (`cursorWordLeft`, `cursorWordRight`) and `ctrl+d` for `deleteCharForward` ([#1043](https://github.com/badlogic/pi-mono/issues/1043) by [@jasonish](https://github.com/jasonish))
- Editor auto-applies single suggestion when force file autocomplete triggers with exactly one match ([#993](https://github.com/badlogic/pi-mono/pull/993) by [@Perlence](https://github.com/Perlence))

### Changed

- Improved `extractCursorPosition` performance: scans lines in reverse order, early-outs when cursor is above viewport, and limits scan to bottom terminal height ([#1004](https://github.com/badlogic/pi-mono/pull/1004) by [@can1357](https://github.com/can1357))
- Autocomplete improvements: better handling of partial matches and edge cases ([#1024](https://github.com/badlogic/pi-mono/pull/1024) by [@Perlence](https://github.com/Perlence))

### Fixed

- Fixed backslash input buffering causing delayed character display in editor and input components ([#1037](https://github.com/badlogic/pi-mono/pull/1037) by [@Perlence](https://github.com/Perlence))
- Fixed markdown table rendering with proper row dividers and minimum column width ([#997](https://github.com/badlogic/pi-mono/pull/997) by [@tmustier](https://github.com/tmustier))

## [0.50.1] - 2026-01-26

## [0.50.0] - 2026-01-26

### Added

- Added `fullRedraws` readonly property to TUI class for tracking full screen redraws
- Added `PI_TUI_WRITE_LOG` environment variable to capture raw ANSI output for debugging

### Fixed

- Fixed appended lines not being committed to scrollback, causing earlier content to be overwritten when viewport fills ([#954](https://github.com/badlogic/pi-mono/issues/954))
- Slash command menu now only triggers when the editor input is otherwise empty ([#904](https://github.com/badlogic/pi-mono/issues/904))
- Center-anchored overlays now stay vertically centered when resizing the terminal taller after a shrink ([#950](https://github.com/badlogic/pi-mono/pull/950) by [@nicobailon](https://github.com/nicobailon))
- Fixed editor multi-line insertion handling and lastAction tracking ([#945](https://github.com/badlogic/pi-mono/pull/945) by [@Perlence](https://github.com/Perlence))
- Fixed editor word wrapping to reserve a cursor column ([#934](https://github.com/badlogic/pi-mono/pull/934) by [@Perlence](https://github.com/Perlence))
- Fixed editor word wrapping to use single-pass backtracking for whitespace handling ([#924](https://github.com/badlogic/pi-mono/pull/924) by [@Perlence](https://github.com/Perlence))
- Fixed Kitty image ID allocation and cleanup to prevent image ID collisions between modules

## [0.49.3] - 2026-01-22

### Added

- `codeBlockIndent` property on `MarkdownTheme` to customize code block content indentation (default: 2 spaces) ([#855](https://github.com/badlogic/pi-mono/pull/855) by [@terrorobe](https://github.com/terrorobe))
- Added Alt+Delete as hotkey for delete word forwards ([#878](https://github.com/badlogic/pi-mono/pull/878) by [@Perlence](https://github.com/Perlence))

### Changed

- Fuzzy matching now scores consecutive matches higher and penalizes gaps more heavily for better relevance ([#860](https://github.com/badlogic/pi-mono/pull/860) by [@mitsuhiko](https://github.com/mitsuhiko))

### Fixed

- Autolinked emails no longer display redundant `(mailto:...)` suffix in markdown output ([#888](https://github.com/badlogic/pi-mono/pull/888) by [@terrorobe](https://github.com/terrorobe))
- Fixed viewport tracking and cursor positioning for overlays and content shrink scenarios
- Autocomplete now allows searches with `/` characters (e.g., `folder1/folder2`) ([#882](https://github.com/badlogic/pi-mono/pull/882) by [@richardgill](https://github.com/richardgill))
- Directory completions for `@` file attachments no longer add trailing space, allowing continued autocomplete into subdirectories

## [0.49.2] - 2026-01-19

## [0.49.1] - 2026-01-18

### Added

- Added undo support to Editor with Ctrl+- hotkey. Undo coalesces consecutive word characters into one unit (fish-style). ([#831](https://github.com/badlogic/pi-mono/pull/831) by [@Perlence](https://github.com/Perlence))
- Added legacy terminal support for Ctrl+symbol keys (Ctrl+\, Ctrl+], Ctrl+-) and their Ctrl+Alt variants. ([#831](https://github.com/badlogic/pi-mono/pull/831) by [@Perlence](https://github.com/Perlence))

## [0.49.0] - 2026-01-17

### Added

- Added `showHardwareCursor` getter and setter to control cursor visibility while keeping IME positioning active. ([#800](https://github.com/badlogic/pi-mono/pull/800) by [@ghoulr](https://github.com/ghoulr))
- Added Emacs-style kill ring editing with yank and yank-pop keybindings. ([#810](https://github.com/badlogic/pi-mono/pull/810) by [@Perlence](https://github.com/Perlence))
- Added legacy Alt+letter handling and Alt+D delete word forward support in the editor keymap. ([#810](https://github.com/badlogic/pi-mono/pull/810) by [@Perlence](https://github.com/Perlence))

## [0.48.0] - 2026-01-16

### Added

- `EditorOptions` with optional `paddingX` for horizontal content padding, plus `getPaddingX()`/`setPaddingX()` methods ([#791](https://github.com/badlogic/pi-mono/pull/791) by [@ferologics](https://github.com/ferologics))

### Changed

- Hardware cursor is now disabled by default for better terminal compatibility. Set `PI_HARDWARE_CURSOR=1` to enable (replaces `PI_NO_HARDWARE_CURSOR=1` which disabled it).

### Fixed

- Decode Kitty CSI-u printable sequences in the editor so shifted symbol keys (e.g., `@`, `?`) work in terminals that enable Kitty keyboard protocol ([#779](https://github.com/badlogic/pi-mono/pull/779) by [@iamd3vil](https://github.com/iamd3vil))

## [0.47.0] - 2026-01-16

### Breaking Changes

- `Editor` constructor now requires `TUI` as first parameter: `new Editor(tui, theme)`. This enables automatic vertical scrolling when content exceeds terminal height. ([#732](https://github.com/badlogic/pi-mono/issues/732))

### Added

- Hardware cursor positioning for IME support in `Editor` and `Input` components. The terminal cursor now follows the text cursor position, enabling proper IME candidate window placement for CJK input. ([#719](https://github.com/badlogic/pi-mono/pull/719))
- `Focusable` interface for components that need hardware cursor positioning. Implement `focused: boolean` and emit `CURSOR_MARKER` in render output when focused.
- `CURSOR_MARKER` constant and `isFocusable()` type guard exported from the package
- Editor now supports Page Up/Down keys (Fn+Up/Down on MacBook) for scrolling through large content ([#732](https://github.com/badlogic/pi-mono/issues/732))
- Expanded keymap coverage for terminal compatibility: added support for Home/End keys in tmux, additional modifier combinations, and improved key sequence parsing ([#752](https://github.com/badlogic/pi-mono/pull/752) by [@richardgill](https://github.com/richardgill))

### Fixed

- Editor no longer corrupts terminal display when text exceeds screen height. Content now scrolls vertically with indicators showing lines above/below the viewport. Max height is 30% of terminal (minimum 5 lines). ([#732](https://github.com/badlogic/pi-mono/issues/732))
- `visibleWidth()` and `extractAnsiCode()` now handle APC escape sequences (`ESC _ ... BEL`), fixing width calculation and string slicing for strings containing cursor markers
- SelectList now handles multi-line descriptions by replacing newlines with spaces ([#728](https://github.com/badlogic/pi-mono/pull/728) by [@richardgill](https://github.com/richardgill))

## [0.46.0] - 2026-01-15

### Fixed

- Keyboard shortcuts (Ctrl+C, Ctrl+D, etc.) now work on non-Latin keyboard layouts (Russian, Ukrainian, Bulgarian, etc.) in terminals supporting Kitty keyboard protocol with alternate key reporting ([#718](https://github.com/badlogic/pi-mono/pull/718) by [@dannote](https://github.com/dannote))

## [0.45.7] - 2026-01-13

## [0.45.6] - 2026-01-13

### Added

- `OverlayOptions` API for overlay positioning and sizing with CSS-like values: `width`, `maxHeight`, `row`, `col` accept numbers (absolute) or percentage strings (e.g., `"50%"`). Also supports `minWidth`, `anchor`, `offsetX`, `offsetY`, `margin`. ([#667](https://github.com/badlogic/pi-mono/pull/667) by [@nicobailon](https://github.com/nicobailon))
- `OverlayOptions.visible` callback for responsive overlays - receives terminal dimensions, return false to hide ([#667](https://github.com/badlogic/pi-mono/pull/667) by [@nicobailon](https://github.com/nicobailon))
- `showOverlay()` now returns `OverlayHandle` with `hide()`, `setHidden(boolean)`, `isHidden()` for programmatic visibility control ([#667](https://github.com/badlogic/pi-mono/pull/667) by [@nicobailon](https://github.com/nicobailon))
- New exported types: `OverlayAnchor`, `OverlayHandle`, `OverlayMargin`, `OverlayOptions`, `SizeValue` ([#667](https://github.com/badlogic/pi-mono/pull/667) by [@nicobailon](https://github.com/nicobailon))
- `truncateToWidth()` now accepts optional `pad` parameter to pad result with spaces to exactly `maxWidth` ([#667](https://github.com/badlogic/pi-mono/pull/667) by [@nicobailon](https://github.com/nicobailon))

### Fixed

- Overlay compositing crash when rendered lines exceed terminal width due to complex ANSI/OSC sequences (e.g., hyperlinks in subagent output) ([#667](https://github.com/badlogic/pi-mono/pull/667) by [@nicobailon](https://github.com/nicobailon))

## [0.45.5] - 2026-01-13

## [0.45.4] - 2026-01-13

## [0.45.3] - 2026-01-13

## [0.45.2] - 2026-01-13

## [0.45.1] - 2026-01-13

## [0.45.0] - 2026-01-13

## [0.44.0] - 2026-01-12

### Added

- `SettingsListOptions` with `enableSearch` for fuzzy filtering in `SettingsList` ([#643](https://github.com/badlogic/pi-mono/pull/643) by [@ninlds](https://github.com/ninlds))
- `pageUp` and `pageDown` key support with `selectPageUp`/`selectPageDown` editor actions ([#662](https://github.com/badlogic/pi-mono/pull/662) by [@aliou](https://github.com/aliou))

### Fixed

- Numbered list items showing "1." for all items when code blocks break list continuity ([#660](https://github.com/badlogic/pi-mono/pull/660) by [@ogulcancelik](https://github.com/ogulcancelik))

## [0.43.0] - 2026-01-11

### Added

- `fuzzyFilter()` and `fuzzyMatch()` utilities for fuzzy text matching
- Slash command autocomplete now uses fuzzy matching instead of prefix matching

### Fixed

- Cursor now moves to end of content on exit, preventing status line from being overwritten ([#629](https://github.com/badlogic/pi-mono/pull/629) by [@tallshort](https://github.com/tallshort))
- Reset ANSI styles after each rendered line to prevent style leakage

## [0.42.5] - 2026-01-11

### Fixed

- Reduced flicker by only re-rendering changed lines ([#617](https://github.com/badlogic/pi-mono/pull/617) by [@ogulcancelik](https://github.com/ogulcancelik))
- Cursor position tracking when content shrinks with unchanged remaining lines
- TUI renders with wrong dimensions after suspend/resume if terminal was resized while suspended ([#599](https://github.com/badlogic/pi-mono/issues/599))
- Pasted content containing Kitty key release patterns (e.g., `:3F` in MAC addresses) was incorrectly filtered out ([#623](https://github.com/badlogic/pi-mono/pull/623) by [@ogulcancelik](https://github.com/ogulcancelik))

## [0.42.4] - 2026-01-10

## [0.42.3] - 2026-01-10

## [0.42.2] - 2026-01-10

## [0.42.1] - 2026-01-09

## [0.42.0] - 2026-01-09

## [0.41.0] - 2026-01-09

## [0.40.1] - 2026-01-09

## [0.40.0] - 2026-01-08

## [0.39.1] - 2026-01-08

## [0.39.0] - 2026-01-08

### Added

- **Experimental:** Overlay compositing for `ctx.ui.custom()` with `{ overlay: true }` option ([#558](https://github.com/badlogic/pi-mono/pull/558) by [@nicobailon](https://github.com/nicobailon))

## [0.38.0] - 2026-01-08

### Added

- `EditorComponent` interface for custom editor implementations
- `StdinBuffer` class to split batched stdin into individual sequences (adapted from [OpenTUI](https://github.com/anomalyco/opentui), MIT license)

### Fixed

- Key presses no longer dropped when batched with other events over SSH ([#538](https://github.com/badlogic/pi-mono/pull/538))

## [0.37.8] - 2026-01-07

### Added

- `Component.wantsKeyRelease` property to opt-in to key release events (default false)

### Fixed

- TUI now filters out key release events by default, preventing double-processing of keys in editors and other components

## [0.37.7] - 2026-01-07

### Fixed

- `matchesKey()` now correctly matches Kitty protocol sequences for unmodified letter keys (needed for key release events)

## [0.37.6] - 2026-01-06

### Added

- Kitty keyboard protocol flag 2 support for key release events. New exports: `isKeyRelease(data)`, `isKeyRepeat(data)`, `KeyEventType` type. Terminals supporting Kitty protocol (Kitty, Ghostty, WezTerm) now send proper key-up events.

## [0.37.5] - 2026-01-06

## [0.37.4] - 2026-01-06

## [0.37.3] - 2026-01-06

## [0.37.2] - 2026-01-05

## [0.37.1] - 2026-01-05

## [0.37.0] - 2026-01-05

### Fixed

- Crash when pasting text with trailing whitespace exceeding terminal width through Markdown rendering ([#457](https://github.com/badlogic/pi-mono/pull/457) by [@robinwander](https://github.com/robinwander))

## [0.36.0] - 2026-01-05

## [0.35.0] - 2026-01-05

## [0.34.2] - 2026-01-04

## [0.34.1] - 2026-01-04

### Added

- Symbol key support in keybinding system: `SymbolKey` type with 32 symbol keys, `Key` constants (e.g., `Key.backtick`, `Key.comma`), updated `matchesKey()` and `parseKey()` to handle symbol input ([#450](https://github.com/badlogic/pi-mono/pull/450) by [@kaofelix](https://github.com/kaofelix))

## [0.34.0] - 2026-01-04

### Added

- `Editor.getExpandedText()` method that returns text with paste markers expanded to their actual content ([#444](https://github.com/badlogic/pi-mono/pull/444) by [@aliou](https://github.com/aliou))

## [0.33.0] - 2026-01-04

### Breaking Changes

- **Key detection functions removed**: All `isXxx()` key detection functions (`isEnter()`, `isEscape()`, `isCtrlC()`, etc.) have been removed. Use `matchesKey(data, keyId)` instead (e.g., `matchesKey(data, "enter")`, `matchesKey(data, "ctrl+c")`). This affects hooks and custom tools that use `ctx.ui.custom()` with keyboard input handling. ([#405](https://github.com/badlogic/pi-mono/pull/405))

### Added

- `Editor.insertTextAtCursor(text)` method for programmatic text insertion ([#419](https://github.com/badlogic/pi-mono/issues/419))
- `EditorKeybindingsManager` for configurable editor keybindings. Components now use `matchesKey()` and keybindings manager instead of individual `isXxx()` functions. ([#405](https://github.com/badlogic/pi-mono/pull/405) by [@hjanuschka](https://github.com/hjanuschka))

### Changed

- Key detection refactored: consolidated `is*()` functions into generic `matchesKey(data, keyId)` function that accepts key identifiers like `"ctrl+c"`, `"shift+enter"`, `"alt+left"`, etc.

## [0.32.3] - 2026-01-03

## [0.32.2] - 2026-01-03

### Fixed

- Slash command autocomplete now triggers for commands starting with `.`, `-`, or `_` (e.g., `/.land`, `/-foo`) ([#422](https://github.com/badlogic/pi-mono/issues/422))

## [0.32.1] - 2026-01-03

## [0.32.0] - 2026-01-03

### Changed

- Editor component now uses word wrapping instead of character-level wrapping for better readability ([#382](https://github.com/badlogic/pi-mono/pull/382) by [@nickseelert](https://github.com/nickseelert))

### Fixed

- Shift+Space, Shift+Backspace, and Shift+Delete now work correctly in Kitty-protocol terminals (Kitty, WezTerm, etc.) instead of being silently ignored ([#411](https://github.com/badlogic/pi-mono/pull/411) by [@nathyong](https://github.com/nathyong))

## [0.31.1] - 2026-01-02

### Fixed

- `visibleWidth()` now strips OSC 8 hyperlink sequences, fixing text wrapping for clickable links ([#396](https://github.com/badlogic/pi-mono/pull/396) by [@Cursivez](https://github.com/Cursivez))

## [0.31.0] - 2026-01-02

### Added

- `isShiftCtrlO()` key detection function for Shift+Ctrl+O (Kitty protocol)
- `isShiftCtrlD()` key detection function for Shift+Ctrl+D (Kitty protocol)
- `TUI.onDebug` callback for global debug key handling (Shift+Ctrl+D)
- `wrapTextWithAnsi()` utility now exported (wraps text to width, preserving ANSI codes)

### Changed

- README.md completely rewritten with accurate component documentation, theme interfaces, and examples
- `visibleWidth()` reimplemented with grapheme-based width calculation, 10x faster on Bun and ~15% faster on Node ([#369](https://github.com/badlogic/pi-mono/pull/369) by [@nathyong](https://github.com/nathyong))

### Fixed

- Markdown component now renders HTML tags as plain text instead of silently dropping them ([#359](https://github.com/badlogic/pi-mono/issues/359))
- Crash in `visibleWidth()` and grapheme iteration when encountering undefined code points ([#372](https://github.com/badlogic/pi-mono/pull/372) by [@HACKE-RC](https://github.com/HACKE-RC))
- ZWJ emoji sequences (rainbow flag, family, etc.) now render with correct width instead of being split into multiple characters ([#369](https://github.com/badlogic/pi-mono/pull/369) by [@nathyong](https://github.com/nathyong))

## [0.29.0] - 2025-12-25

### Added

- **Auto-space before pasted file paths**: When pasting a file path (starting with `/`, `~`, or `.`) and the cursor is after a word character, a space is automatically prepended for better readability. Useful when dragging screenshots from macOS. ([#307](https://github.com/badlogic/pi-mono/pull/307) by [@mitsuhiko](https://github.com/mitsuhiko))
- **Word navigation for Input component**: Added Ctrl+Left/Right and Alt+Left/Right support for word-by-word cursor movement. ([#306](https://github.com/badlogic/pi-mono/pull/306) by [@kim0](https://github.com/kim0))
- **Full Unicode input**: Input component now accepts Unicode characters beyond ASCII. ([#306](https://github.com/badlogic/pi-mono/pull/306) by [@kim0](https://github.com/kim0))

### Fixed

- **Readline-style Ctrl+W**: Now skips trailing whitespace before deleting the preceding word, matching standard readline behavior. ([#306](https://github.com/badlogic/pi-mono/pull/306) by [@kim0](https://github.com/kim0))
