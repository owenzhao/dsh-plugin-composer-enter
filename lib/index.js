/**
 * Host half of @owenzhao_is_here/dsh-composer-enter.
 *
 * The browser half owns the key handling: it turns a bare Enter in the DSH
 * composer into a line break and leaves Cmd/Ctrl+Enter to send. The host only
 * keeps the small state file that records what the browser half is doing, so
 * the shell can tell whether the plugin is live in a page.
 */
import { readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Route the browser reports to and the settings tab reads from. */
const STATUS_ROUTE = "/composer-enter/status";
/** Runtime state lives outside the Loader row so the browser can change it. */
const STATE_DIR = join(process.env.DSH_HOME ?? join(homedir(), ".dsh"), "state");
const STATE_FILE = join(STATE_DIR, "composer-enter.json");

/**
 * Read a request body, with a cap.
 * @param {import("node:http").IncomingMessage} req - the request.
 * @param {number} limit - the largest body accepted.
 * @returns {Promise<string>} the body text.
 */
function readBody(req, limit = 8192) {
	return new Promise((resolve) => {
		let body = "";
		req.on("data", (chunk) => {
			body += chunk;
			if (body.length > limit) req.destroy();
		});
		req.on("end", () => resolve(body));
		req.on("error", () => resolve(""));
	});
}

/**
 * The recorded runtime state.
 * @returns {object} the state of the browser half.
 */
function readState() {
	try {
		return JSON.parse(readFileSync(STATE_FILE, "utf8")) ?? {};
	} catch {
		return {};
	}
}

/**
 * Merge a patch into the runtime state.
 * @param {object} patch - the fields to update.
 * @returns {object} the new state.
 */
function writeState(patch) {
	const next = { ...readState(), ...patch, updatedAt: Date.now() };
	try {
		mkdirSync(STATE_DIR, { recursive: true });
		writeFileSync(STATE_FILE, `${JSON.stringify(next, null, 1)}\n`);
		chmodSync(STATE_FILE, 0o600);
	} catch {
		// A read-only home only loses the report, never the key handling.
	}
	return next;
}

/**
 * Install the host half.
 * @param {object} ctx - the plugin context.
 */
export function apply(ctx) {
	ctx.inject(["webServer"], (scoped) => {
		try {
			const dispose = scoped.webServer.register({
				kind: "exact",
				path: STATUS_ROUTE,
				handler: async (req, res) => {
					res.setHeader("content-type", "application/json; charset=utf-8");
					res.setHeader("cache-control", "no-store");
					if (req.method === "POST") {
						try {
							const patch = JSON.parse((await readBody(req)) || "{}");
							const clean = {};
							if (typeof patch.enabled === "boolean") clean.enabled = patch.enabled;
							if (typeof patch.intercepts === "number") clean.intercepts = patch.intercepts;
							if (typeof patch.lastInterceptAt === "number") clean.lastInterceptAt = patch.lastInterceptAt;
							if (typeof patch.lastError === "string") clean.lastError = patch.lastError;
							if (typeof patch.touchFirst === "boolean") clean.touchFirst = patch.touchFirst;
							if (patch.imeGuard && typeof patch.imeGuard === "object") {
								clean.imeGuard = {
									status: typeof patch.imeGuard.status === "string" ? patch.imeGuard.status : "",
									count: typeof patch.imeGuard.count === "number" ? patch.imeGuard.count : 0,
									lastAt: typeof patch.imeGuard.lastAt === "number" ? patch.imeGuard.lastAt : 0
								};
							}
							if (patch.multilineGuard && typeof patch.multilineGuard === "object") {
								clean.multilineGuard = {
									count: typeof patch.multilineGuard.count === "number" ? patch.multilineGuard.count : 0,
									lastAt: typeof patch.multilineGuard.lastAt === "number" ? patch.multilineGuard.lastAt : 0
								};
							}
							if (patch.instruction === null || typeof patch.instruction === "string") clean.instruction = patch.instruction;
							if (patch.selftest === null || typeof patch.selftest === "object") clean.selftest = patch.selftest;
							res.end(JSON.stringify(writeState(clean)));
						} catch (error) {
							res.statusCode = 400;
							res.end(JSON.stringify({ error: "invalid JSON body" }));
						}
						return;
					}
					res.end(JSON.stringify(readState()));
				}
			});
			scoped.effect(() => dispose, "composer-enter: status route");
		} catch (error) {
			// Running without a web server (headless) simply has no browser half.
		}
	});
}
