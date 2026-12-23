/**
 * Tests for extensions/tasks.ts. They run the installed pi with a fake model,
 * so every tool call is scripted. Set EXTENSION to test another copy.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { after, before, describe, test } from "node:test";

const EXTENSION = process.env.EXTENSION ?? join(homedir(), ".pi/agent/extensions/tasks.ts");
const servers = [];
const dirs = [];
let unique = process.pid * 1000;
/** A sleep that `alive` can find again: the fraction is the marker. */
const marker = () => `${++unique}`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function alive(mark) {
	const lines = execFileSync("ps", ["-axo", "pid=,stat=,args="], { encoding: "utf8" }).split("\n");
	return lines.filter((line) => line.includes(`.${mark}`) && !/^\s*\d+\s+Z/.test(line));
}
async function gone(mark, ms = 6000) {
	for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (alive(mark).length === 0) return true;
	return false;
}
async function appears(mark, ms = 15000) {
	for (const end = Date.now() + ms; Date.now() < end; await wait(50)) if (alive(mark).length > 0) return true;
	return false;
}

/** Each step is a text answer, or a list of [tool, input]. A function gets the request's messages. */
async function model(steps) {
	const requests = [];
	const server = createServer(async (request, response) => {
		let body = "";
		for await (const chunk of request) body += chunk;
		const { messages } = JSON.parse(body);
		const index = requests.push(messages) - 1;
		let step = steps[index] ?? "no more steps";
		if (typeof step === "function") step = await step(messages);
		const delta =
			typeof step === "string"
				? { role: "assistant", content: step }
				: {
						role: "assistant",
						tool_calls: step.map(([name, input], i) => ({
							index: i,
							id: `call_${index}_${i}`,
							type: "function",
							function: { name, arguments: JSON.stringify(input) },
						})),
					};
		const chunk = (choice) =>
			`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model: "fake", choices: [{ index: 0, ...choice }] })}\n\n`;
		response.writeHead(200, { "content-type": "text/event-stream" });
		response.write(chunk({ delta, finish_reason: null }));
		response.write(chunk({ delta: {}, finish_reason: typeof step === "string" ? "stop" : "tool_calls" }));
		response.end("data: [DONE]\n\n");
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	servers.push(server);
	const agentDir = mkdtempSync(join(tmpdir(), "pi-tasks-test-"));
	dirs.push(agentDir);
	const fake = { id: "fake", name: "fake", input: ["text"], contextWindow: 100000, maxTokens: 1000 };
	writeFileSync(
		join(agentDir, "models.json"),
		JSON.stringify({
			providers: {
				fake: {
					baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
					api: "openai-completions",
					apiKey: "none",
					models: [fake],
				},
			},
		}),
	);
	return { requests, agentDir };
}

function start(agentDir, args, env = {}) {
	const flags = ["--offline", "--no-session", "-ne", "-e", EXTENSION, "--model", "fake/fake"];
	const child = spawn("pi", [...flags, ...args], {
		cwd: agentDir,
		env: { ...process.env, PI_CODING_AGENT_DIR: agentDir, TMPDIR: agentDir, ...env },
		stdio: ["pipe", "pipe", "pipe"],
	});
	const run = { child, out: "", err: "", started: Date.now() };
	child.stdout.on("data", (data) => (run.out += data));
	child.stderr.on("data", (data) => (run.err += data));
	run.closed = new Promise((resolve) =>
		child.on("close", (code, signal) => {
			run.ms = Date.now() - run.started;
			resolve({ code, signal });
		}),
	);
	return run;
}
/** `pi -p` until it ends. */
async function print(steps, env) {
	const fake = await model(steps);
	const run = start(fake.agentDir, ["-p", "go"], env);
	run.child.stdin.end();
	const { code } = await run.closed;
	return { ...run, code, requests: fake.requests };
}
const textOf = (message) =>
	typeof message.content === "string" ? message.content : message.content.map((part) => part.text ?? "").join("");
const last = (messages) => textOf(messages.at(-1));

after(() => {
	for (const server of servers) server.close();
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("tasks", { concurrency: 8 }, () => {
	test("a short command works as before", async () => {
		const run = await print([[["bash", { command: "echo one; echo two >&2; exit 3" }]], "done"]);
		assert.equal(run.out.trim(), "done");
		assert.equal(last(run.requests[1]), "one\ntwo\n\n\nCommand exited with code 3");
	});

	test("timeout still stops a command, with what `timeout` started", async () => {
		const mark = marker();
		const run = await print([[["bash", { command: `timeout 300.${mark} sleep 300.${mark}; echo`, timeout: 1 }]], "done"]);
		assert.match(last(run.requests[1]), /Command timed out after 1 seconds/);
		assert.ok(await gone(mark));
	});

	test("without a UI, the agent joins its tasks, and they run at the same time", async () => {
		const run = await print([
			[
				["bash", { command: "sleep 3; echo first", run_in_background: true }],
				["bash", { command: "sleep 3; echo second; exit 4", run_in_background: true }],
			],
			"early answer",
			"final answer",
		]);
		assert.equal(run.code, 0);
		assert.equal(run.out.trim(), "final answer");
		assert.match(last(run.requests[1]), /runs in the background as task b\d/);
		const tail = run.requests[2].slice(-2).map(textOf).join("\n");
		assert.match(tail, /exited with code 0 after 3s[^]*first/);
		assert.match(tail, /exited with code 4 after 3s[^]*second/);
		assert.equal(run.requests.length, 3);
		assert.ok(run.ms < 6000, `took ${run.ms} ms`);
	});

	test("a slow command moves to the background by itself", async () => {
		const run = await print([[["bash", { command: "echo begin; sleep 3; echo end" }]], "early", "final"], {
			PI_TASKS_AUTO_BACKGROUND_S: "1",
		});
		assert.match(last(run.requests[1]), /still running after 1 seconds[^]*begin/);
		assert.match(last(run.requests[2]), /exited with code 0[^]*begin\nend/);
		assert.equal(run.out.trim(), "final");
	});

	test("a background command that fails at once returns its result directly", async () => {
		const run = await print([[["bash", { command: "no-such-command", run_in_background: true }]], "done"]);
		assert.match(last(run.requests[1]), /command not found[^]*exited with code 127/);
		assert.equal(run.requests.length, 2);
	});

	test("a task that ends while the agent works arrives as a message", async () => {
		const run = await print([
			[["bash", { command: "sleep 2; echo ready", run_in_background: true }]],
			[["bash", { command: "sleep 3" }]],
			"done",
		]);
		assert.match(last(run.requests[2]), /Automatic message[^]*ready/);
		assert.equal(run.requests.length, 3);
	});

	test("a stop_on_finish task is stopped, not joined", async () => {
		const mark = marker();
		const server = { command: `echo up; sleep 300.${mark}`, run_in_background: true, stop_on_finish: true };
		const run = await print([[["bash", server]], () => (alive(mark).length ? "server was up" : "no server")]);
		assert.equal(run.out.trim(), "server was up");
		assert.equal(run.requests.length, 2);
		assert.ok(await gone(mark));
	});

	test("a server stays up while the agent joins another task", async () => {
		const mark = marker();
		const run = await print([
			[
				["bash", { command: `sleep 300.${mark}`, run_in_background: true, stop_on_finish: true }],
				["bash", { command: "sleep 2; echo tests", run_in_background: true }],
			],
			"early",
			() => (alive(mark).length ? "still up" : "gone too early"),
		]);
		assert.equal(run.out.trim(), "still up");
		assert.ok(await gone(mark));
	});

	test("the join has a limit, and the agent hears about it", async () => {
		const mark = marker();
		const run = await print(
			[[["bash", { command: `echo working; sleep 300.${mark}`, run_in_background: true }]], "early", "final"],
			{ PI_TASKS_JOIN_LIMIT_S: "2" },
		);
		assert.match(last(run.requests[2]), /was stopped \(it was still running 2 seconds after you finished\)[^]*working/);
		assert.equal(run.out.trim(), "final");
		assert.ok(await gone(mark));
	});

	test("the agent can list and stop tasks, and SIGTERM comes before SIGKILL", async () => {
		const mark = marker();
		const command = `trap 'echo bye > bye.txt; exit' TERM; sleep 300.${mark} & wait`;
		const fake = await model([
			[["bash", { command, run_in_background: true }]],
			[["tasks", { action: "list" }]],
			[["tasks", { action: "stop", id: "b1" }]],
			[["tasks", { action: "stop", id: "b9" }]],
			"done",
		]);
		const run = start(fake.agentDir, ["-p", "go"]);
		run.child.stdin.end();
		await run.closed;
		assert.match(last(fake.requests[2]), /^b1: running for/);
		assert.equal(last(fake.requests[3]), "Task b1 is stopped.");
		assert.match(last(fake.requests[4]), /There is no background task b9/);
		assert.equal(fake.requests.length, 5);
		assert.ok(existsSync(join(fake.agentDir, "bye.txt")));
		assert.ok(await gone(mark));
	});

	for (const signal of ["SIGTERM", "SIGHUP", "SIGKILL"]) {
		test(`${signal} on pi stops its commands`, async () => {
			const [task, front] = [marker(), marker()];
			const fake = await model([
				[
					["bash", { command: `timeout 300.${task} sleep 300.${task}`, run_in_background: true }],
					["bash", { command: `timeout 300.${front} sleep 300.${front}; echo` }],
				],
			]);
			const run = start(fake.agentDir, ["-p", "go"]);
			run.child.stdin.end();
			assert.ok((await appears(task)) && (await appears(front)));
			await wait(1500);
			run.child.kill(signal);
			await run.closed;
			assert.ok(await gone(task), alive(task).join("\n"));
			assert.ok(await gone(front), alive(front).join("\n"));
			assert.equal(fake.requests.length, 1);
		});
	}

	test("SIGTERM during the join stops the tasks and pi", async () => {
		const mark = marker();
		const fake = await model([[["bash", { command: `sleep 300.${mark}`, run_in_background: true }]], "early", "no"]);
		const run = start(fake.agentDir, ["-p", "go"]);
		run.child.stdin.end();
		assert.ok(await appears(mark));
		await wait(3000);
		run.child.kill("SIGTERM");
		await run.closed;
		assert.ok(await gone(mark));
		assert.equal(fake.requests.length, 2);
	});

	test("with a UI: no join, a wake-up when idle, and Escape spares the tasks", async () => {
		const [front, server] = [marker(), marker()];
		const fake = await model([
			[["bash", { command: "sleep 3; echo built", run_in_background: true }]],
			"started it",
			"saw the result",
			[["bash", { command: `sleep 300.${server}`, run_in_background: true }]],
			[["bash", { command: `timeout 300.${front} sleep 300.${front}; echo` }]],
		]);
		const run = start(fake.agentDir, ["--mode", "rpc"]);
		const events = [];
		createInterface({ input: run.child.stdout }).on("line", (line) => events.push(JSON.parse(line)));
		const settled = async (count) => {
			for (const end = Date.now() + 20000; Date.now() < end; await wait(50))
				if (events.filter((event) => event.type === "agent_settled").length >= count) return true;
			return false;
		};
		const send = (command) => run.child.stdin.write(`${JSON.stringify(command)}\n`);
		send({ type: "prompt", message: "go" });
		assert.ok(await settled(1));
		assert.equal(fake.requests.length, 2);
		assert.ok(await settled(2));
		assert.match(last(fake.requests[2]), /exited with code 0[^]*built/);
		send({ type: "prompt", message: "again" });
		assert.ok((await appears(server)) && (await appears(front)));
		send({ type: "abort" });
		assert.ok(await settled(3));
		assert.ok(await gone(front), alive(front).join("\n"));
		assert.equal(alive(server).length, 1);
		assert.ok(events.some((event) => JSON.stringify(event).includes("Command aborted")));
		run.child.stdin.end();
		await run.closed;
		assert.ok(await gone(server));
	});
});
