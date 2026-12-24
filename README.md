---
description: "Composer key policy for DeepSeek Harness: a bare Enter inserts a line break, Cmd/Ctrl+Enter sends."
kind: "package-reference"
---

# @owenzhao_is_here/dsh-composer-enter

[简体中文](./README.zh.md) | English

> [DSH Plugins](https://owenzhao.github.io/dsh-plugins/) · my DeepSeek Harness plugin collection

Retakes the Enter key in the DSH composer: **a bare Enter inserts a line break, and Cmd/Ctrl+Enter sends** (the Send button keeps working).

DSH registers its Enter keymap at CRITICAL priority — it shows up in Settings → Keyboard shortcuts as a fixed, grey entry — so no later plugin can override it. This plugin takes the key at the DOM level instead.

![DSH composer on macOS: pressing Enter leaves a two-line draft](docs/screenshot.png)

*Real macOS app screenshot: Enter inserts a line break instead of sending.*

## Behaviour

| Key | DSH default | With this plugin |
| --- | --- | --- |
| Enter | send | line break |
| Shift+Enter | line break | line break (unchanged) |
| Cmd/Ctrl+Enter | send (complementary delivery while busy) | unchanged |
| Send button | send | unchanged |

Two cases keep DSH's own behaviour:

- While the `/` or `@` menu is open, Enter belongs to the menu.
- A claimed slash command at the start of the draft still runs on Enter.

Touch-first devices are left alone: there the return key is the only way to send.

## IME guard

WeChat's voice "AI cleanup" can hand over several paragraphs separated by newlines in one composition. Android Chromium responds by moving the managed text node into the last paragraph and creating paragraphs Lexical does not know; when Lexical reconciles the DOM, the model keeps only that last paragraph. The earlier paragraphs vanish entirely. This is a browser/IME/Lexical coordination problem, independent of whether a send key was pressed; ordinary paste takes another path and is unaffected.

The plugin puts two guards on the composer's Lexical editor:

- It records the text node and range an `insertCompositionText` is about to replace in `beforeinput`. When the following `input` command arrives it restores the DOM and node the browser mangled, then feeds the full `data` through the composer's own selection `insertText` path. Remaining duplicate `input` and `compositionend` dispatches are finished off by the plugin, so Lexical does not cut at the trailing newline a second time.
- It keeps the original null-payload Enter guard: an Enter Lexical dispatches with no event object at the end of a composition never sends a message. Event shapes that do not enter the recovery path above still cannot send by accident.

Both guards ignore the Enter switch above and are active on every platform, desktop and mobile. Multiline recovery only takes over an `insertCompositionText` whose two endpoints sit in the same ordinary text node and whose data contains a newline. Ranges across reference chips, cross-node selections, or events without a usable target range keep Lexical's own behaviour; the plugin never guesses and backfills the whole draft.

## Install

```sh
dsh plugin --profile <profile> add @owenzhao_is_here/dsh-composer-enter
```

The package is a bundle: `dsh.bundle.patch` inserts its `composer-enter` row, so there is no manual `cordis.patch.yml` edit to make. For a local checkout, use

```sh
dsh plugin --profile <profile> add link:/absolute/path/dsh-plugin-composer-enter
```

## Switch

Settings → Plugins → "回车发送" turns the behaviour off and back on. The switch lives in the browser's localStorage (`dsh.composer-enter.enabled`).

## How it works

1. A capture-phase `keydown` listener on `document` takes bare Enters; anything with ⌘/Ctrl/Alt/Shift is left alone.
2. The event must come from the composer's own editable surface (`[data-composer-input="true"]`).
3. The key is cancelled and re-sent as Shift+Enter.

Step 3 is the whole trick: DSH's keymap lets Shift+Enter fall through (`if (event?.shiftKey === true) return false`), and the plain-text editor then inserts the line break — exactly what Shift+Enter does today.

The IME guard uses the editor's own command map: it finds the `KEY_ENTER_COMMAND` object the composer already registered and registers against that same object at priority `12`, which `registerCommand` masks into the CRITICAL bucket and prepends, so it runs before DSH's handler and consumes the null-payload dispatch.

Multiline recovery hangs off the same command map with `INPUT_COMMAND` and `COMPOSITION_END_COMMAND`, plus a capture-phase `beforeinput` listener on the editor root. `beforeinput` only reads and saves the target text node, its node-local offsets, and the structure to check around the replacement. At `input` time it puts the DOM and node back the way the model had them and calls the composer's own selection insertion path — no replacement input and no copy of DSH's layout or projection code. It only uses the node API on the Lexical editor object and the DOM target range.

## State file

The browser half reports its runtime state to the host, which writes `~/.dsh/state/composer-enter.json` (intercept count, last intercept time, switch state, IME guard status and count, and multiline voice recovery count and time).

## Self-test

When the host route `GET /composer-enter/status` carries `instruction: "selftest"`, the browser runs a probe in the current page: it gives the composer a caret, sends one bare Enter, and checks that a line break — not a send — came out, then restores the composer. The result lands in the `selftest` field of the same state file and shows up in the settings tab.

Host-side changes need a DSH restart; browser-side changes only need a page refresh.
