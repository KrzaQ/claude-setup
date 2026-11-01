/**
 * pi status line, in the layout of the Claude Code one (claude-setup's
 * claude/files/statusline-command.sh).
 *   LEFT : badges  cwd  +added -removed   (git working-tree change vs HEAD)
 *   RIGHT: model  thinking  (used/usable  P%)
 * "usable" is where auto-compaction starts, not the model's whole window: the
 * window minus pi's reserveTokens for the model. The count turns red once the
 * percentage passes 90%. Local models have no rate limits, so the Claude
 * line's 5h and 7d parts have no counterpart here.
 *
 * Above the line, a full-width warning shows while pi-censor is not loaded.
 * pi has no permission prompts of its own, and pi starts without a word when
 * pi-censor's files are missing.
 */
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

// The same colors as the Claude line: normal weight only, except the badges
// that exist to be impossible to miss.
const RESET = "\x1b[0m";
const BADGE_PROD = "\x1b[41;1;37m";
const CYAN = "\x1b[36m";
const GREY = "\x1b[90m";
const LBLUE = "\x1b[94m";
const ORANGE = "\x1b[38;5;208m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const MAGENTA = "\x1b[35m";
const RED = "\x1b[31m";

// pi-censor reports that it is loaded with setStatus under this key. No entry
// means it did not load, and every tool call runs unchecked.
const CENSOR_KEY = "pi-censor";
const CENSOR_WARNING = "⚠  NO CENSOR: pi-censor is not loaded, so every tool call runs without a check.  ⚠";

// pi's built-in compaction reserve, when no setting names one.
const DEFAULT_RESERVE_TOKENS = 16384;

// Ramps green to red with the thinking level, like the effort level on the
// Claude line.
const THINKING_COLOR: Record<string, string> = {
	off: GREY,
	minimal: GREEN,
	low: GREEN,
	medium: CYAN,
	high: YELLOW,
	xhigh: MAGENTA,
	max: RED,
};

function git(cwd: string, args: string[]): Promise<string> {
	return new Promise((resolve) => {
		execFile("git", args, { cwd, timeout: 2000 }, (err, stdout) => resolve(err ? "" : stdout));
	});
}

function tilde(path: string): string {
	const home = homedir();
	return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/** Sums the +added -removed columns of `git diff --numstat` output. */
function countLines(numstat: string): [number, number] {
	let added = 0;
	let removed = 0;
	for (const line of numstat.split("\n")) {
		const [a, r] = line.split("\t");
		if (/^[0-9]+$/.test(a ?? "")) added += Number(a);
		if (/^[0-9]+$/.test(r ?? "")) removed += Number(r);
	}
	return [added, removed];
}

export default function (pi: ExtensionAPI) {
	// The git top level of the session's directory, when it is in a repo.
	let project: string | undefined;
	let added = 0;
	let removed = 0;
	let requestRender: (() => void) | undefined;

	async function refreshGit(cwd: string): Promise<void> {
		project = (await git(cwd, ["rev-parse", "--show-toplevel"])).trim() || undefined;
		// Unstaged and staged changes, as the Claude line counts them.
		const [ua, ur] = countLines(await git(cwd, ["diff", "--numstat"]));
		const [sa, sr] = countLines(await git(cwd, ["diff", "--cached", "--numstat"]));
		added = ua + sa;
		removed = ur + sr;
		requestRender?.();
	}

	/**
	 * The context size at which pi starts auto-compaction:
	 * contextWindow - reserveTokens (docs/compaction.md). reserveTokens falls
	 * back from the model's override to the ordinary setting to pi's default.
	 * pi.getSettings() is the effective settings, with trusted project
	 * settings merged in.
	 */
	function usableTokens(modelKey: string, contextWindow: number): number {
		const compaction = pi.getSettings().compaction;
		if (compaction?.enabled === false) return contextWindow;
		const reserve =
			compaction?.modelOverrides?.[modelKey]?.reserveTokens ?? compaction?.reserveTokens ?? DEFAULT_RESERVE_TOKENS;
		return Math.max(1, contextWindow - reserve);
	}

	function warningLine(width: number): string {
		const text = truncateToWidth(` ${CENSOR_WARNING} `, width);
		const pad = " ".repeat(Math.max(0, width - visibleWidth(text)));
		return `${BADGE_PROD}${text}${pad}${RESET}`;
	}

	function statusLine(width: number, ctx: ExtensionContext, statuses: ReadonlyMap<string, string>): string {
		let left = "";
		if (process.env.PRODUCTION) left += `${BADGE_PROD} PRODUCTION ${RESET} `;
		if (process.env.LIMES_VERSION) left += `${ORANGE}LIM${RESET} `;

		const cwd = ctx.cwd;
		if (project && cwd !== project && cwd.startsWith(`${project}/`)) {
			left += `${GREY}${tilde(project)}${RESET}${LBLUE}/${cwd.slice(project.length + 1)}${RESET}`;
		} else {
			left += `${GREY}${tilde(cwd)}${RESET}`;
		}
		if (added > 0 || removed > 0) left += ` ${GREEN}+${added}${RESET} ${RED}-${removed}${RESET}`;

		// The default footer shows other extensions' status texts; this one
		// replaces it, so it shows them too. pi-censor's own text is the
		// expected state and stays out of the way.
		for (const [key, text] of statuses) {
			if (key !== CENSOR_KEY) left += `  ${GREY}${text}${RESET}`;
		}

		const model = ctx.model;
		// The id, not the display name: models.json display names carry the
		// quantization and context size, and push the line past the width.
		let right = `${ORANGE}${model?.id ?? "no model"}${RESET}`;
		if (model?.reasoning) {
			const level = pi.getThinkingLevel();
			right += ` ${THINKING_COLOR[level] ?? CYAN}${level}${RESET}`;
		}
		const usage = ctx.getContextUsage();
		if (usage && model) {
			const usable = usableTokens(`${model.provider}/${model.id}`, usage.contextWindow);
			const total = `${Math.floor(usable / 1000)}k`;
			if (usage.tokens == null) {
				// Unknown right after a compaction, until the next response.
				right += ` (${ORANGE}?/${total}${RESET})`;
			} else {
				const percent = Math.round((usage.tokens / usable) * 100);
				const color = percent >= 90 ? RED : ORANGE;
				right += ` (${color}${Math.floor(usage.tokens / 1000)}k/${total} ${percent}%${RESET})`;
			}
		}

		const pad = " ".repeat(Math.max(1, width - visibleWidth(left) - visibleWidth(right)));
		return truncateToWidth(left + pad + right, width);
	}

	pi.on("session_start", async (_event, ctx) => {
		if (!ctx.hasUI) return;
		await refreshGit(ctx.cwd);
		ctx.ui.setFooter((tui, _theme, footerData) => {
			requestRender = () => tui.requestRender();
			const unsubscribe = footerData.onBranchChange(() => void refreshGit(ctx.cwd));
			return {
				dispose() {
					unsubscribe();
					requestRender = undefined;
				},
				invalidate() {},
				render(width: number): string[] {
					const statuses = footerData.getExtensionStatuses();
					const lines = statuses.has(CENSOR_KEY) ? [] : [warningLine(width)];
					lines.push(statusLine(width, ctx, statuses));
					return lines;
				},
			};
		});
	});

	// A tool call may have changed the working tree.
	pi.on("tool_execution_end", (_event, ctx) => void refreshGit(ctx.cwd));
	pi.on("agent_settled", (_event, ctx) => void refreshGit(ctx.cwd));
}
