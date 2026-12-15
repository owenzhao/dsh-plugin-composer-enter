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

Voice input can submit a message nobody sent. When an IME commits a transcription whose last character is a newline (WeChat's voice typing does this for every paragraph break), Lexical dispatches its Enter command with a **null payload** — no keydown, no click. DSH checks the composing state only when the payload is an event, so that dispatch submits whatever the draft holds mid-transcription: a multi-paragraph dictation sends one paragraph and keeps the rest.

The plugin registers a guard on the composer's Lexical editor that swallows every null-payload Enter. Nothing is sent and no line break is added; the committed text stays in the composer until the send button is pressed. The guard ignores the Enter switch above and is active on every platform, desktop and mobile.

## Install

```sh
dsh plugin --profile <profile> add github:owenzhao/dsh-plugin-composer-enter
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

## State file

The browser half reports its runtime state to the host, which writes `~/.dsh/state/composer-enter.json` (intercept count, last intercept time, switch state, IME guard status and count).

## Self-test

When the host route `GET /composer-enter/status` carries `instruction: "selftest"`, the browser runs a probe in the current page: it gives the composer a caret, sends one bare Enter, and checks that a line break — not a send — came out, then restores the composer. The result lands in the `selftest` field of the same state file and shows up in the settings tab.

Host-side changes need a DSH restart; browser-side changes only need a page refresh.
