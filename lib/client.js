/**
 * Browser half of @owenzhao_is_here/dsh-composer-enter.
 *
 * DSH's composer sends on a bare Enter. This plugin takes that key away: a bare
 * Enter becomes a line break, and Cmd/Ctrl+Enter keeps sending. The swap is done
 * at the DOM level because DSH registers its Enter keymap at CRITICAL priority,
 * which no later plugin can override.
 *
 * The interception re-sends the key as Shift+Enter. DSH's keymap lets a
 * Shift+Enter fall through to the plain-text editor, which inserts the line
 * break — the same result Shift+Enter already has today.
 */
window.__ModuleLoader__.load({
	id: "@owenzhao_is_here/dsh-composer-enter",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		const React = require("react");

		/** Services this browser plugin waits for before `apply` runs. */
		const inject = ["slots", "locale"];
		const NS = "composer-enter";
		const DICTS = {
			zh: {
				"tab.label": "回车发送",
				"settings.intro": "回车只换行，发送要按 ⌘/Ctrl+Enter；发送按钮不受影响。",
				"settings.imeIntro": "输入法守卫始终开启：语音输入在组词收尾时发出的那条回车不会发送消息，草稿会留在框里。",
				"settings.switchTitle": "回车换行（⌘/Ctrl+Enter 发送）",
				"settings.switchHint": "关掉后恢复 DSH 默认：回车直接发送。手机端不生效。",
				"settings.stats": "本页已拦截 {count} 次回车 · 最近一次 {time}",
				"settings.guard": "输入法守卫：{note}",
				"settings.selftest": "自检：{note}",
				"settings.error": "异常：{message}",
				"guard.active": "已生效，已拦下 {count} 次组词回车",
				"guard.waiting": "等待输入框挂载",
				"guard.unsupported": "输入框不是 Lexical 编辑器，未安装",
				"guard.failed": "安装失败",
				"guard.idle": "尚未安装",
				"selftest.missing": "没有找到输入框",
				"selftest.draftNotEmpty": "草稿不是空的，跳过自检",
				"selftest.passed": "回车已变成换行",
				"selftest.other": "回车插入了 {count} 个换行",
				"selftest.summary.ok": "自检通过：{note}",
				"selftest.summary.fail": "自检失败：{note}"
			},
			en: {
				"tab.label": "Enter key",
				"settings.intro": "Enter inserts a line break; use Cmd/Ctrl+Enter to send. The Send button still works.",
				"settings.imeIntro": "The IME guard is always on: a composition-closing Enter from your input method will not send the message — the draft stays in the composer.",
				"settings.switchTitle": "Enter inserts a line break (Cmd/Ctrl+Enter sends)",
				"settings.switchHint": "Turn off for the DSH default: Enter sends. This does not apply on touch devices.",
				"settings.stats": "{count} Enters intercepted on this page · last {time}",
				"settings.guard": "IME guard: {note}",
				"settings.selftest": "Self-test: {note}",
				"settings.error": "Error: {message}",
				"guard.active": "Active — {count} composition Enters blocked",
				"guard.waiting": "Waiting for the composer to mount",
				"guard.unsupported": "The composer is not a Lexical editor; guard not installed",
				"guard.failed": "Could not install the guard",
				"guard.idle": "Not installed yet",
				"selftest.missing": "No composer found",
				"selftest.draftNotEmpty": "Draft is not empty; self-test skipped",
				"selftest.passed": "Enter produced a line break",
				"selftest.other": "Enter inserted {count} line breaks",
				"selftest.summary.ok": "Self-test passed: {note}",
				"selftest.summary.fail": "Self-test failed: {note}"
			}
		};

		/** Identity translation until the Client locale service hands one over. */
		let translate = (key, params) => {
			const template = DICTS.zh[key] ?? DICTS.en[key] ?? key;
			if (params === undefined) return template;
			return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match));
		};
		const t = (key, params) => translate(key, params);

		/**
		 * The composer marks its editable surface with this attribute. It is the
		 * only surface the plugin touches: the inline editor of a queued message
		 * and every other input keep their own Enter behaviour.
		 */
		const DRAFT_SELECTOR = '[data-composer-input="true"]';
		/** localStorage key holding the runtime switch; missing means enabled. */
		const ENABLED_KEY = "dsh.composer-enter.enabled";
		/** Host route the browser reports its state to. */
		const STATUS_ROUTE = "/composer-enter/status";
		/** How often the browser reports its state. */
		const REPORT_MS = 4000;

		/** How many bare Enters this page turned into line breaks. */
		let intercepts = 0;
		/** When the last bare Enter was turned into a line break. */
		let lastInterceptAt = 0;
		/** Last failure worth showing in the settings tab. */
		let lastError = "";
		/** Result of the last in-page probe, when the host asked for one. */
		let lastSelfTest;
		/** The listener of the current page load, so a reload replaces it. */
		let listening = false;

		/**
		 * Whether the plugin currently rewrites Enter.
		 * @returns {boolean} true when the bare Enter becomes a line break.
		 */
		function enabled() {
			try {
				return window.localStorage.getItem(ENABLED_KEY) !== "0";
			} catch (error) {
				return true;
			}
		}

		/**
		 * Remember the runtime switch for the next page load.
		 * @param {boolean} value - the new switch state.
		 */
		function remember(value) {
			try {
				window.localStorage.setItem(ENABLED_KEY, value ? "1" : "0");
			} catch (error) {
				// A page without storage keeps the switch for this load only.
			}
		}

		/**
		 * Whether this page runs on a soft keyboard. There the return key is the
		 * only way to send, so the plugin keeps out of the way.
		 * @returns {boolean} true on a touch-first device.
		 */
		function touchFirst() {
			try {
				return window.matchMedia("(hover: none) and (pointer: coarse)").matches;
			} catch (error) {
				return false;
			}
		}

		/** Command types Lexical's composer Enter handler answers to. */
		const ENTER_COMMAND_TYPES = ["KEY_ENTER_COMMAND", "keyEnterCommand"];
		/**
		 * Priority that lands in Lexical's CRITICAL bucket but ahead of the entry
		 * DSH already holds. `registerCommand` masks the priority with 7 and
		 * appends only when the mask equals it, so 12 (~4) goes to the front of
		 * the same list, and dispatch walks that list from the front.
		 */
		const ENTER_GUARD_PRIORITY = 12;
		/** How often the guard looks for a composer editor it has not covered yet. */
		const GUARD_POLL_MS = 1000;

		/** The composer editor the guard sits on. */
		let guardedEditor = null;
		/** Removes the guard from that editor. */
		let guardedDispose = null;
		/** Guard state for the settings tab: idle, waiting, active, unsupported, failed. */
		let guardStatus = "idle";
		/** How many composition-closing Enters the guard kept out of the submit path. */
		let guardedCount = 0;
		/** When the guard last ate one of those Enters. */
		let guardedAt = 0;
		/** Whether the composer watch is already polling on this page load. */
		let guarding = false;

		/**
		 * The Enter command object this editor already holds. The command map is
		 * keyed by object identity, so a lookalike would register against a key
		 * the editor never dispatches.
		 * @param {object} editor - the composer's Lexical editor.
		 * @returns {object|null} the command object, or null when none is found.
		 */
		function enterCommand(editor) {
			try {
				const commands = editor && editor._commands;
				if (!commands || typeof commands.keys !== "function") return null;
				for (const command of commands.keys()) {
					const type = command && command.type;
					if (typeof type === "string" && ENTER_COMMAND_TYPES.includes(type)) return command;
				}
			} catch (error) {
				lastError = String(error && error.message ? error.message : error);
			}
			return null;
		}

		/**
		 * Keep a composition-closing Enter from submitting.
		 *
		 * When an IME commits text whose last character is a newline, Lexical
		 * dispatches its Enter command with a null payload — no keydown, no click.
		 * DSH only checks the composing state when the payload is an event, so that
		 * dispatch submits the half-transcribed draft. Swallowing it keeps the
		 * committed text in the composer until the send button is pressed.
		 * @param {object|null} event - the command payload.
		 * @returns {boolean} true when the dispatch was consumed.
		 */
		function guardEnter(event) {
			if (event !== null) return false;
			guardedCount += 1;
			guardedAt = Date.now();
			return true;
		}

		/**
		 * Install the guard on the composer editor, and again after a remount that
		 * hands the composer a new editor object.
		 */
		function guardComposer() {
			if (typeof document === "undefined") return;
			const root = document.querySelector(DRAFT_SELECTOR);
			const editor = root && root.__lexicalEditor;
			if (!editor) {
				if (guardedEditor === null) guardStatus = "waiting";
				return;
			}
			if (editor === guardedEditor) return;
			const command = enterCommand(editor);
			if (command === null) {
				// The editor exists before its keymap does; the next poll retries.
				guardStatus = "waiting";
				return;
			}
			if (typeof guardedDispose === "function") {
				try {
					guardedDispose();
				} catch (error) {
					// The old editor may already be gone; the new one still gets a guard.
				}
			}
			guardedDispose = null;
			guardedEditor = editor;
			try {
				guardedDispose = editor.registerCommand(command, guardEnter, ENTER_GUARD_PRIORITY);
				guardStatus = "active";
			} catch (error) {
				guardStatus = "failed";
				lastError = String(error && error.message ? error.message : error);
			}
		}

		/**
		 * Install the guard now and keep looking, because the composer mounts
		 * after the plugin and can be remounted under a new editor object.
		 */
		function watchComposer() {
			guardComposer();
			if (guarding) return;
			guarding = true;
			setInterval(guardComposer, GUARD_POLL_MS);
		}

		/**
		 * Whether the key event is a bare Enter that belongs to the composer.
		 * @param {KeyboardEvent} event - the key event under test.
		 * @returns {boolean} true when the plugin should rewrite the key.
		 */
		function bareEnter(event) {
			if (event.key !== "Enter") return false;
			if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
			if (event.isComposing === true || event.keyCode === 229) return false;
			return true;
		}

		/**
		 * Rewrite one bare Enter into a line break.
		 * @param {KeyboardEvent} event - the key event under test.
		 */
		function onKeyDown(event) {
			try {
				if (!enabled()) return;
				if (touchFirst()) return;
				if (!bareEnter(event)) return;
				const target = event.target;
				if (!target || typeof target.closest !== "function") return;
				const root = target.closest(DRAFT_SELECTOR);
				if (!root || root.isContentEditable !== true) return;
				// The slash and mention menus own Enter while they are open.
				if (document.querySelector("[data-trigger-menu]")) return;
				// A claimed slash command keeps Enter: it runs the command.
				if (root.querySelector("[data-composer-command]")) return;
				event.preventDefault();
				event.stopPropagation();
				root.dispatchEvent(
					new KeyboardEvent("keydown", {
						key: "Enter",
						code: "Enter",
						keyCode: 13,
						which: 13,
						shiftKey: true,
						bubbles: true,
						cancelable: true,
						composed: true
					})
				);
				intercepts += 1;
				lastInterceptAt = Date.now();
			} catch (error) {
				lastError = String(error && error.message ? error.message : error);
			}
		}

		/**
		 * Put the listener in place, replacing the one of a previous page load.
		 *
		 * The listener sits on `window` rather than `document`: the capture path
		 * runs window → document → … → target, so a key stopped here never
		 * reaches a listener an earlier bundle left behind on `document`.
		 */
		function listen() {
			if (listening) return;
			listening = true;
			try {
				if (window.__dshComposerEnterListener) {
					window.removeEventListener("keydown", window.__dshComposerEnterListener, true);
					document.removeEventListener("keydown", window.__dshComposerEnterListener, true);
				}
				window.__dshComposerEnterListener = onKeyDown;
			} catch (error) {
				// A page without a window still gets one listener.
			}
			window.addEventListener("keydown", onKeyDown, true);
		}

		/**
		 * Report the runtime state to the host, so the shell and the settings
		 * tab can show whether the plugin is live in this page.
		 */
		function report(extra) {
			try {
				fetch(STATUS_ROUTE, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						enabled: enabled(),
						intercepts,
						lastInterceptAt,
						lastError,
						touchFirst: touchFirst(),
						imeGuard: { status: guardStatus, count: guardedCount, lastAt: guardedAt },
						...(extra ?? {})
					})
				}).catch(() => {
					// A page without the host route simply has nothing to report to.
				});
			} catch (error) {
				// Reporting is a courtesy, never a requirement.
			}
		}

		/**
		 * Count the line breaks the composer holds. A line break renders as a
		 * plain `<br>` plus the managed one Lexical marks.
		 * @param {HTMLElement} root - the composer surface.
		 * @returns {number} how many line breaks it holds.
		 */
		function breaks(root) {
			return root.querySelectorAll("[data-lexical-managed-linebreak]").length;
		}

		/**
		 * Remove every line break the composer holds. The probe uses it to clean
		 * up after itself.
		 * @param {HTMLElement} root - the composer surface.
		 */
		function clearBreaks(root) {
			for (let index = 0; index < 32 && breaks(root) > 0; index += 1) {
				root.dispatchEvent(
					new KeyboardEvent("keydown", {
						key: "Backspace",
						code: "Backspace",
						keyCode: 8,
						which: 8,
						bubbles: true,
						cancelable: true,
						composed: true
					})
				);
			}
		}

		/**
		 * Wait a moment, so the editor can pick up a selection or render an edit.
		 * @param {number} ms - how long to wait.
		 * @returns {Promise<void>} resolved after the wait.
		 */
		function pause(ms) {
			return new Promise((resolve) => setTimeout(resolve, ms));
		}

		/**
		 * Prove the interception in this very page: a bare Enter has to become a
		 * line break in the composer instead of a send.
		 * @returns {Promise<object>} what the probe saw.
		 */
		async function selfTest() {
			const root = document.querySelector(DRAFT_SELECTOR);
			if (!root) return { ok: false, note: t("selftest.missing"), noteKey: "selftest.missing" };
			if ((root.textContent ?? "").trim().length > 0) return { ok: false, note: t("selftest.draftNotEmpty"), noteKey: "selftest.draftNotEmpty" };
			const previous = document.activeElement;
			try {
				root.focus();
				// Give the editor a caret: it only inserts a line break with a
				// selection of its own. A probe character is the quickest way to
				// get one, and it is taken away again afterwards.
				root.dispatchEvent(
					new InputEvent("beforeinput", {
						bubbles: true,
						cancelable: true,
						inputType: "insertText",
						data: "x"
					})
				);
				await pause(80);
				clearBreaks(root);
				const before = breaks(root);
				root.dispatchEvent(
					new KeyboardEvent("keydown", {
						key: "Enter",
						code: "Enter",
						keyCode: 13,
						which: 13,
						bubbles: true,
						cancelable: true,
						composed: true
					})
				);
				await pause(80);
				const after = breaks(root);
				// Take the probe character and every line break away again.
				for (let index = 0; index < 16; index += 1) {
					const hasText = (root.textContent ?? "").length > 0;
					const hasBreaks = breaks(root) > 0;
					if (!hasText && !hasBreaks) break;
					root.dispatchEvent(
						new KeyboardEvent("keydown", {
							key: "Backspace",
							code: "Backspace",
							keyCode: 8,
							which: 8,
							bubbles: true,
							cancelable: true,
							composed: true
						})
					);
					await pause(20);
				}
				await pause(60);
				return {
					ok: after === before + 1,
					breaks: after - before,
					left: breaks(root),
					note: after === before + 1 ? t("selftest.passed") : t("selftest.other", { count: after - before }),
					noteKey: after === before + 1 ? "selftest.passed" : "selftest.other",
					noteParams: after === before + 1 ? undefined : { count: after - before },
					at: Date.now()
				};
			} catch (error) {
				return { ok: false, note: String(error && error.message ? error.message : error), at: Date.now() };
			} finally {
				if (previous && typeof previous.focus === "function" && previous !== root) {
					try {
						previous.focus();
					} catch (error) {
						// The old focus is a courtesy.
					}
				}
			}
		}

		/**
		 * Ask the host whether it wants something from this page.
		 */
		function poll() {
			try {
				fetch(STATUS_ROUTE, { cache: "no-store" })
					.then((response) => (response.ok ? response.json() : undefined))
					.then(async (state) => {
						if (!state || state.instruction !== "selftest") return;
						const result = await selfTest();
						lastSelfTest = result;
						lastError = "";
						report({ instruction: null, selftest: result });
					})
					.catch(() => {
						// A page without the host route simply has nothing to poll.
					});
			} catch (error) {
				// Polling is a courtesy, never a requirement.
			}
		}

		/** One labelled switch row inside the settings tab. */
		function SwitchRow({ title, hint, checked, onChange }) {
			return React.createElement(
				"div",
				{
					style: {
						display: "flex",
						alignItems: "center",
						justifyContent: "space-between",
						gap: 16,
						padding: "14px 0",
						borderBottom: "0.5px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12))"
					}
				},
				React.createElement(
					"div",
					null,
					React.createElement(
						"div",
						{ style: { fontSize: 14, color: "var(--dsw-alias-label-primary, inherit)" } },
						title
					),
					hint
						? React.createElement(
								"div",
								{ style: { fontSize: 12, marginTop: 4, color: "var(--dsw-alias-label-tertiary, rgba(0,0,0,.55))" } },
								hint
							)
						: null
				),
				React.createElement("input", {
					type: "checkbox",
					checked: Boolean(checked),
					onChange: (event) => onChange(event.target.checked),
					style: { width: 18, height: 18, cursor: "pointer", accentColor: "#0a84ff" }
				})
			);
		}

		/**
		 * One line of status for the IME guard.
		 * @param {object} guard - the reported guard state.
		 * @returns {string} the label shown in the settings tab.
		 */
		function guardNote(guard) {
			const status = guard && guard.status ? guard.status : "idle";
			const count = guard && typeof guard.count === "number" ? guard.count : 0;
			if (status === "active") return t("guard.active", { count });
			if (status === "waiting") return t("guard.waiting");
			if (status === "unsupported") return t("guard.unsupported");
			if (status === "failed") return t("guard.failed");
			return t("guard.idle");
		}

		/** Settings → Plugins tab: the plugin's runtime switches. */
		function ComposerEnterSettings() {
			const [on, setOn] = React.useState(enabled());
			const [stats, setStats] = React.useState({ intercepts: 0, lastInterceptAt: 0, lastError: "", selftest: undefined });

			React.useEffect(() => {
				const timer = setInterval(() => {
					setStats({
						intercepts,
						lastInterceptAt,
						lastError,
						selftest: lastSelfTest,
						imeGuard: { status: guardStatus, count: guardedCount, lastAt: guardedAt }
					});
					report();
					poll();
				}, REPORT_MS);
				return () => clearInterval(timer);
			}, []);

			const toggle = (checked) => {
				remember(checked);
				setOn(checked);
				report();
			};

			const lastSeen = stats.lastInterceptAt > 0 ? new Date(stats.lastInterceptAt).toLocaleTimeString() : "—";

			return React.createElement(
				"div",
				{ style: { padding: "4px 0 8px" } },
				React.createElement(
					"div",
					{ style: { fontSize: 13, opacity: 0.7, padding: "8px 0 4px" } },
					t("settings.intro")
				),
				React.createElement(
					"div",
					{ style: { fontSize: 12, opacity: 0.7, padding: "0 0 4px" } },
					t("settings.imeIntro")
				),
				React.createElement(SwitchRow, {
					title: t("settings.switchTitle"),
					hint: t("settings.switchHint"),
					checked: on,
					onChange: toggle
				}),
				React.createElement(
					"div",
					{ style: { fontSize: 12, opacity: 0.7, padding: "10px 0 0" } },
					t("settings.stats", { count: stats.intercepts, time: lastSeen })
				),
				React.createElement(
					"div",
					{ style: { fontSize: 12, opacity: 0.7, padding: "4px 0 0" } },
					t("settings.guard", { note: guardNote(stats.imeGuard) })
				),
				stats.selftest
					? React.createElement(
							"div",
							{ style: { fontSize: 12, opacity: 0.7, padding: "4px 0 0" } },
							t("settings.selftest", { note: stats.selftest.noteKey ? t(stats.selftest.noteKey, stats.selftest.noteParams) : stats.selftest.note })
						)
					: null,
				stats.lastError
					? React.createElement(
							"div",
							{
								style: {
									fontSize: 12,
									padding: "4px 0 0",
									color: "var(--dsw-alias-state-error-primary, #c00)"
								}
							},
							t("settings.error", { message: stats.lastError })
						)
					: null
			);
		}

		/**
		 * Mount this plugin's page into Settings as a `settings.section` entry.
		 * @param {object} ctx - the client context.
		 */
		function registerSettingsTab(ctx) {
			try {
				ctx.slots.inject("settings.section", () =>
					ctx.slots.register(
						{
							name: "settings.section",
							id: "composer-enter",
							order: 41,
							label: () => t("tab.label"),
							locale: NS
						},
						ComposerEnterSettings
					)
				);
			} catch (error) {
				lastError = String(error && error.message ? error.message : error);
			}
		}

		/**
		 * Install the plugin in the client.
		 * @param {object} ctx - the client context.
		 */
		function apply(ctx) {
			try {
				if (ctx.locale !== undefined && typeof ctx.locale.register === "function") {
					const dispose = ctx.locale.register(NS, DICTS);
					ctx.effect(() => dispose, "composer-enter: locale");
					translate = ctx.locale.bind(NS);
				}
			} catch (error) {
				// The built-in Chinese copy still renders when the locale service is absent.
			}
			listen();
			watchComposer();
			registerSettingsTab(ctx);
			report();
			poll();
			setInterval(() => {
				report();
				poll();
			}, REPORT_MS);
		}

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
