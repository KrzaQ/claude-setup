/**
 * Background tasks: lets the `bash` tool run a command in the background.
 *
 * - `run_in_background` starts a command as a task. A command that is still
 *   running after AUTO_BACKGROUND_S becomes a task by itself.
 * - When a task ends, the agent gets a message with the result. An idle agent
 *   starts a turn for it.
 * - Without a UI (`pi -p`, and so every subagent) the process ends with the
 *   agent. There the agent joins its tasks: pi waits up to JOIN_LIMIT_S, stops
 *   what is left, and gives the results to the agent for one more turn. A task
 *   with `stop_on_finish` is stopped instead of joined.
 * - No task outlives pi. A guard process stops them when pi is killed.
 *
 * pi's own bash tool still runs every command, so its output format, its
 * truncation and its `timeout` stay the same. The tool keeps the name `bash`,
 * because pi-censor finds shell commands by that name.
 *
 * The settings `shellPath` and `shellCommandPrefix` have no effect here. pi
 * does not give them to an extension.
 */
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmdirSync, rmSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StringEnum } from "@earendil-works/pi-ai";
import {
	type BashOperations,
	createBashToolDefinition,
	createLocalBashOperations,
	type ExtensionAPI,
	type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

const AUTO_BACKGROUND_S = Number(process.env.PI_TASKS_AUTO_BACKGROUND_S) || 120;
const JOIN_LIMIT_S = Number(process.env.PI_TASKS_JOIN_LIMIT_S) || 600;
/** A background command that ends this soon, for example on a typo, returns its result directly. */
const QUICK_S = 1;
const STOP_GRACE_S = 3;
const MAX_LOG_BYTES = 1024 ** 3;
const TAIL_CHARS = 4000;
const STATUS_KEY = "tasks";

/**
 * `stop GRACE PID...` stops the shells and everything below them. It looks at
 * the session id too, because `timeout` moves its command to another process
 * group, and a child of a dead shell has another parent. macOS prints no
 * usable session id, so there only the parent links count.
 */
const STOP_FUNCTION = `
tree() {
	{ ps -axo pid=,ppid=,sess= 2>/dev/null; } | awk -v r="$1" '
		{ parent[$1] = $2; if ($1 == r || $3 == r) found[$1] = 1 }
		END {
			do { more = 0; for (p in parent) if (!(p in found) && (parent[p] in found)) { found[p] = 1; more = 1 } } while (more)
			for (p in found) print p
		}'
}
stop() {
	tenths=$(($1 * 10)); shift
	pids=; for root in "$@"; do pids="$pids $(tree "$root")"; done
	if [ "$tenths" -gt 0 ]; then
		for pid in $pids; do kill -TERM "$pid" 2>/dev/null; done
		while [ "$tenths" -gt 0 ]; do
			alive=; for pid in $pids; do kill -0 "$pid" 2>/dev/null && alive=1; done
			[ -n "$alive" ] || break
			sleep 0.1; tenths=$((tenths - 1))
		done
	fi
	for root in "$@"; do pids="$pids $(tree "$root")"; kill -KILL -- "-$root" 2>/dev/null; done
	for pid in $pids; do kill -KILL "$pid" 2>/dev/null; done
	return 0
}
`;

/** Its stdin closes when pi ends, however pi ends. Then it stops what still has a pid file. */
const GUARD_SCRIPT = `${STOP_FUNCTION}
trap '' HUP INT TERM
while read -r _; do :; done
set --
for file in "$PI_TASKS_DIR"/*.pid; do
	[ -s "$file" ] && set -- "$@" "$(cat "$file")"
	rm -f "$file"
done
[ $# -gt 0 ] && stop ${STOP_GRACE_S} "$@"
rmdir "$PI_TASKS_DIR" 2>/dev/null
`;

interface Task {
	id: string;
	command: string;
	pidFile: string;
	logPath: string;
	log?: number;
	logBytes: number;
	tail: string;
	startedAt: number;
	endedAt?: number;
	background: boolean;
	stopOnFinish: boolean;
	/** How it ended, for example "exited with code 0". */
	outcome?: string;
	/** Why pi or the user stopped it. */
	stopReason?: string;
	/** Nobody needs a message about the end. */
	quiet: boolean;
	controller: AbortController;
	/** Resolves when the command ended and its processes are cleaned up. It never rejects. */
	done: Promise<void>;
}

const sleep = (seconds: number) =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, seconds * 1000).unref();
	});

function duration(task: Task): string {
	const seconds = Math.round(((task.endedAt ?? Date.now()) - task.startedAt) / 1000);
	return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m${seconds % 60}s`;
}

function oneLine(command: string): string {
	const line = command.replace(/\s+/g, " ").trim();
	return line.length > 100 ? `${line.slice(0, 99)}…` : line;
}

export default function (pi: ExtensionAPI) {
	// Without process groups and `ps`, a task could not be stopped reliably.
	if (process.platform === "win32") return;

	const local = createLocalBashOperations();
	const tasks = new Map<string, Task>();
	let nextId = 1;
	let dir: string | undefined;
	let guard: ChildProcess | undefined;
	let context: ExtensionContext | undefined;
	/** Set while the agent joins its tasks. Results collect here instead of going out as messages. */
	let joined: Task[] | undefined;

	const running = () => [...tasks.values()].filter((task) => task.background && task.endedAt === undefined);

	/** Starts the guard on the first command, and again if it died. */
	function taskDir(): string {
		dir ??= mkdtempSync(join(tmpdir(), "pi-tasks-"));
		if (!guard || guard.exitCode !== null || guard.signalCode !== null) {
			guard = spawn("/bin/sh", ["-c", GUARD_SCRIPT], {
				detached: true,
				env: { ...process.env, PI_TASKS_DIR: dir },
				stdio: ["pipe", "ignore", "ignore"],
			});
			guard.on("error", () => {});
			guard.stdin?.on("error", () => {});
			guard.unref();
			(guard.stdin as unknown as { unref?: () => void })?.unref?.();
		}
		return dir;
	}

	function stopProcesses(task: Task, graceSeconds: number): Promise<void> {
		let pid: string;
		try {
			pid = readFileSync(task.pidFile, "utf8").trim();
		} catch {
			return Promise.resolve();
		}
		if (!/^\d+$/.test(pid)) return Promise.resolve();
		return new Promise((resolve) => {
			execFile(
				"/bin/sh",
				["-c", `${STOP_FUNCTION}\nstop "$@"`, "stop", String(graceSeconds), pid],
				{ timeout: (graceSeconds + 5) * 1000 },
				() => resolve(),
			);
		});
	}

	async function stop(task: Task, reason: string, graceSeconds = STOP_GRACE_S): Promise<void> {
		if (task.endedAt !== undefined) return;
		task.stopReason ??= reason;
		await stopProcesses(task, graceSeconds);
		task.controller.abort();
		await Promise.race([task.done, sleep(5)]);
	}

	function record(task: Task, data: Buffer): void {
		task.tail = (task.tail + data.toString("utf8")).slice(-TAIL_CHARS);
		if (task.logBytes > MAX_LOG_BYTES) return;
		try {
			task.log ??= openSync(task.logPath, "a", 0o600);
			writeSync(task.log, data);
		} catch {
			// The command matters more than its log.
		}
		task.logBytes += data.length;
		if (task.logBytes > MAX_LOG_BYTES && task.background) void stop(task, "its output passed 1 GB");
	}

	/** pi's local shell, plus a pid file for the guard, a log, and a cleanup of killed commands. */
	function operations(task: Task): BashOperations {
		return {
			exec: async (command, cwd, options) => {
				const pidFile = `'${task.pidFile.replaceAll("'", "'\\''")}'`;
				let killed = true;
				try {
					const result = await local.exec(`echo $$ >| ${pidFile}; ${command}`, cwd, {
						...options,
						onData: (data) => {
							record(task, data);
							options.onData(data);
						},
					});
					// The processes of a stopped task die before the abort signal fires.
					if (task.stopReason) throw new Error("aborted");
					killed = result.exitCode === null || result.exitCode > 128;
					return result;
				} finally {
					// pi kills only the process group of the shell.
					if (killed) await stopProcesses(task, 0);
					rmSync(task.pidFile, { force: true });
				}
			},
		};
	}

	function report(task: Task): string {
		const output = task.tail.trim();
		return [
			"[Automatic message about a background task. The user did not write it.]",
			`Task ${task.id} ${task.outcome} after ${duration(task)}.`,
			`Command: ${task.command}`,
			...(task.logBytes > 0 ? [`Full output: ${task.logPath}`] : []),
			output ? `End of the output:\n${output}` : "It printed no output.",
		].join("\n");
	}

	const message = (task: Task) => ({ customType: "background-task", content: report(task), display: true });

	function showStatus(): void {
		if (!context?.hasUI) return;
		const count = running().length;
		context.ui.setStatus(STATUS_KEY, count === 0 ? undefined : `${count} task${count === 1 ? "" : "s"}`);
	}

	/** The end of a command, in the foreground or in the background. */
	function finish(task: Task, outcome: string): void {
		task.endedAt = Date.now();
		task.outcome = task.stopReason ? `was stopped (${task.stopReason})` : outcome;
		if (task.log !== undefined) closeSync(task.log);
		if (!task.background) {
			tasks.delete(task.id);
			rmSync(task.logPath, { force: true });
			return;
		}
		showStatus();
		if (task.quiet) return;
		if (joined) joined.push(task);
		else {
			try {
				pi.sendMessage(message(task), { triggerTurn: true, deliverAs: "steer" });
			} catch {
				// The session is closing, so nobody is left to read it.
			}
		}
	}

	const base = createBashToolDefinition(process.cwd());

	pi.registerTool({
		...base,
		description:
			`${base.description} A command that is still running after ${AUTO_BACKGROUND_S} seconds moves to the background ` +
			"and becomes a task. You get a message when a task ends.",
		promptGuidelines: [
			...(base.promptGuidelines ?? []),
			"Set run_in_background on bash for servers, watchers and long commands, then go on with other work. Do not use `&` or `nohup` for that.",
			"Do not poll a background task with sleep. When you have nothing else to do, end your turn. The result comes to you in a message.",
		],
		parameters: Type.Object({
			...base.parameters.properties,
			run_in_background: Type.Optional(
				Type.Boolean({ description: "Run the command as a background task and return at once" }),
			),
			stop_on_finish: Type.Optional(
				Type.Boolean({
					description:
						"For a command that never ends by itself, such as a server. When a subagent finishes, the task is stopped instead of waited for",
				}),
			),
		}),
		// A command in the background has no exit code yet.
		outputSchema: undefined,
		async execute(toolCallId, params, signal, onUpdate, ctx) {
			const id = `b${nextId++}`;
			const files = taskDir();
			const task: Task = {
				id,
				command: params.command,
				pidFile: join(files, `${id}.pid`),
				logPath: join(files, `${id}.log`),
				logBytes: 0,
				tail: "",
				startedAt: Date.now(),
				background: false,
				stopOnFinish: params.stop_on_finish === true,
				quiet: false,
				controller: new AbortController(),
				done: Promise.resolve(),
			};
			tasks.set(id, task);

			const onAbort = () => void stop(task, "the user interrupted it", 0);
			signal?.addEventListener("abort", onAbort, { once: true });
			if (signal?.aborted) task.controller.abort();

			const result = createBashToolDefinition(ctx.cwd, { operations: operations(task) }).execute(
				toolCallId,
				{ command: params.command, timeout: params.timeout },
				task.controller.signal,
				(update) => {
					if (!task.background) onUpdate?.(update);
				},
				ctx,
			);
			task.done = result.then(
				(value) => {
					const text = value.content.map((part) => (part.type === "text" ? part.text : "")).join("");
					const failed = (value as { isError?: boolean }).isError && /Command exited with code (\d+)$/.exec(text);
					finish(task, `exited with code ${failed ? failed[1] : 0}`);
				},
				(error) => {
					const last = String(error instanceof Error ? error.message : error).split("\n\n").pop();
					finish(task, `failed: ${last}`);
				},
			);

			const wait = params.run_in_background ? Math.min(QUICK_S, AUTO_BACKGROUND_S) : AUTO_BACKGROUND_S;
			let timer: ReturnType<typeof setTimeout> | undefined;
			const ended = await Promise.race([
				task.done.then(() => true),
				new Promise<false>((resolve) => {
					timer = setTimeout(() => resolve(false), wait * 1000);
				}),
			]);
			clearTimeout(timer);
			// While an abort is under way, the command is not a task. Its end is the result.
			if (ended || signal?.aborted) return result;

			signal?.removeEventListener("abort", onAbort);
			task.background = true;
			showStatus();
			const output = task.tail.trim();
			const text = [
				params.run_in_background
					? `The command runs in the background as task ${id}.`
					: `The command is still running after ${wait} seconds. It moved to the background as task ${id}. Do not start it again.`,
				`Its output goes to ${task.logPath}.`,
				"You get a message when it ends. Go on with other work, or end your turn if there is none.",
				...(output ? [`Output so far:\n${output}`] : []),
			].join("\n");
			return { content: [{ type: "text", text }], details: undefined };
		},
	});

	pi.registerTool({
		name: "tasks",
		label: "tasks",
		description: "List the background tasks that bash started, or stop one of them",
		promptSnippet: "List or stop background tasks",
		parameters: Type.Object({
			action: StringEnum(["list", "stop"] as const),
			id: Type.Optional(Type.String({ description: "The task to stop, for example b1" })),
		}),
		async execute(_toolCallId, params) {
			const reply = (text: string) => ({ content: [{ type: "text" as const, text }], details: undefined });
			if (params.action === "list") {
				const lines = [...tasks.values()]
					.filter((task) => task.background)
					.map((task) => {
						const state = task.endedAt === undefined ? "running for" : `${task.outcome} after`;
						return `${task.id}: ${state} ${duration(task)}. Output: ${task.logPath}. Command: ${oneLine(task.command)}`;
					});
				return reply(lines.join("\n") || "There are no background tasks.");
			}
			const task = params.id === undefined ? undefined : tasks.get(params.id);
			if (!task?.background) throw new Error(`There is no background task ${params.id ?? "without an id"}.`);
			if (task.endedAt !== undefined) return reply(`Task ${task.id} had already ended: it ${task.outcome}.`);
			task.quiet = true;
			await stop(task, "you stopped it");
			return reply(`Task ${task.id} is stopped.`);
		},
	});

	pi.registerCommand("tasks", {
		description: "Show background tasks, and stop them",
		handler: async (_args, ctx) => {
			const active = running();
			if (active.length === 0) return ctx.ui.notify("There are no background tasks.", "info");
			const labels = active.map((task) => `${task.id}  ${duration(task)}  ${oneLine(task.command)}`);
			const task = active[labels.indexOf((await ctx.ui.select("Background tasks", labels)) ?? "")];
			if (!task) return;
			const action = await ctx.ui.select(oneLine(task.command), ["Show output", "Stop"]);
			if (action === "Show output") ctx.ui.notify(`${task.logPath}\n${task.tail.trim() || "(no output)"}`, "info");
			if (action === "Stop") await stop(task, "the user stopped it");
		},
	});

	pi.on("session_start", (_event, ctx) => {
		context = ctx;
	});

	pi.on("agent_before_settle", async (event, ctx) => {
		// With a UI, the session lives on and the message starts a turn later.
		if (ctx.hasUI || event.continue || ctx.hasPendingMessages()) return;
		const waitFor = running().filter((task) => !task.stopOnFinish);
		// After an error, another turn would hide that error.
		if (waitFor.length === 0 || event.outcome !== "completed") return;

		joined = [];
		await Promise.race([Promise.all(waitFor.map((task) => task.done)), sleep(JOIN_LIMIT_S)]);
		const late = waitFor.filter((task) => task.endedAt === undefined);
		await Promise.all(late.map((task) => stop(task, `it was still running ${JOIN_LIMIT_S} seconds after you finished`)));
		const entries = joined.map((task) => ({ type: "custom_message" as const, ...message(task) }));
		joined = undefined;
		return { entries: [...event.entries, ...entries], continue: true };
	});

	pi.on("session_shutdown", async () => {
		const open = [...tasks.values()].filter((task) => task.endedAt === undefined);
		for (const task of open) task.quiet = true;
		await Promise.all(open.map((task) => stop(task, "pi ended")));
		tasks.clear();
		guard?.stdin?.end();
		guard = undefined;
		try {
			// Logs stay, because the session or a report can name them.
			if (dir) rmdirSync(dir);
		} catch {}
		dir = undefined;
	});
}
