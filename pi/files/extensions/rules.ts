/**
 * Machine rules: loads every `rules/*.md` file from pi's agent directory
 * into the system prompt as a context file, the way pi loads AGENTS.md.
 *
 * The rules hold instructions for this machine only: its hosts, tools and
 * paths. On machines that also run Claude Code, `rules` is a link to
 * `~/.claude/rules`, so both programs read the same files. A missing
 * directory loads nothing.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";

function loadRules(dir: string): Array<{ path: string; content: string }> {
	let names: string[];
	try {
		names = readdirSync(dir).filter((name) => name.endsWith(".md")).sort();
	} catch {
		return [];
	}
	const rules: Array<{ path: string; content: string }> = [];
	for (const name of names) {
		const path = join(dir, name);
		try {
			rules.push({ path, content: readFileSync(path, "utf8") });
		} catch {
			// An unreadable file is left out, not fatal.
		}
	}
	return rules;
}

export default function (pi: ExtensionAPI) {
	const dir = join(getAgentDir(), "rules");

	pi.on("before_agent_start", (event) => {
		// Read on every run, so that an edited rule counts from the next turn.
		const rules = loadRules(dir);
		if (rules.length === 0) return;
		const files = (event.systemPromptOptions.contextFiles ??= []);
		for (const rule of rules) {
			if (!files.some((file) => file.path === rule.path)) files.push(rule);
		}
	});
}
