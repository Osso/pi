import { execFile } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/**
 * What the target machine does with the session's folder (cwd) during a move:
 * use the folder it has, clone the source's git repository, add the source's worktree, or create an empty folder.
 */
export type FolderPlan =
	| { action: "existing" }
	| { action: "create" }
	| { action: "clone"; origin: string; branch: string; repoPath: string }
	| { action: "worktree"; origin: string; branch: string; repoPath: string; worktreePath: string };

/** A move refused or failed with a protocol error code and a reason for the user. */
export class MoveError extends Error {
	readonly code: string;

	constructor(code: string, message: string) {
		super(message);
		this.code = code;
	}
}

type GitResult = { ok: boolean; stdout: string; stderr: string };

/** At most this many changed files or unpushed commits are named in a refusal. */
const LISTED_ITEMS = 20;

function git(args: string[]): Promise<GitResult> {
	return new Promise((resolve) => {
		execFile(
			"git",
			args,
			{ env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, maxBuffer: 16 * 1_048_576 },
			(error, stdout, stderr) => resolve({ ok: !error, stdout: stdout.trim(), stderr: stderr.trim() }),
		);
	});
}

export function isDirectory(path: string): boolean {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

function listed(title: string, lines: string[]): string {
	const shown = lines.slice(0, LISTED_ITEMS).map((line) => `  ${line}`);
	if (lines.length > LISTED_ITEMS) shown.push(`  ... and ${lines.length - LISTED_ITEMS} more`);
	return `${title}\n${shown.join("\n")}`;
}

/** Uncommitted changes and commits that are not on origin's copy of the branch, as refusal paragraphs. */
async function unpublishedWork(repo: string, branch: string): Promise<string[]> {
	const problems: string[] = [];
	const status = await git(["-C", repo, "status", "--porcelain"]);
	if (!status.ok) throw new MoveError("git_failed", `git status failed in ${repo}: ${status.stderr}`);
	if (status.stdout) problems.push(listed(`Uncommitted changes in ${repo}:`, status.stdout.split("\n")));
	const remoteBranch = `refs/remotes/origin/${branch}`;
	const pushed = await git(["-C", repo, "rev-parse", "--verify", "-q", remoteBranch]);
	if (!pushed.ok) {
		problems.push(`Branch ${branch} is not pushed to origin.`);
		return problems;
	}
	const ahead = await git(["-C", repo, "log", "--format=%h %s", `${remoteBranch}..HEAD`]);
	if (!ahead.ok) throw new MoveError("git_failed", `git log failed in ${repo}: ${ahead.stderr}`);
	if (ahead.stdout) problems.push(listed(`Commits not on origin/${branch}:`, ahead.stdout.split("\n")));
	return problems;
}

/**
 * Plans the folder for a target machine that does not have `cwd`. A git repository with an `origin` remote is
 * cloned (a worktree: its main repository is cloned and the worktree added), refused when it has uncommitted
 * changes or commits that are not on origin; a folder that is not a repository is created empty.
 */
export async function planMissingFolder(cwd: string): Promise<FolderPlan> {
	if (!isDirectory(cwd)) return { action: "create" };
	const top = await git(["-C", cwd, "rev-parse", "--show-toplevel"]);
	if (!top.ok) return { action: "create" };
	const repoTop = top.stdout;
	const origin = await git(["-C", repoTop, "remote", "get-url", "origin"]);
	if (!origin.ok)
		throw new MoveError(
			"no_origin",
			`${repoTop} is a git repository without an origin remote, so the target cannot clone it.`,
		);
	const branch = (await git(["-C", repoTop, "symbolic-ref", "--short", "-q", "HEAD"])).stdout;
	if (!branch) throw new MoveError("detached_head", `${repoTop} has a detached HEAD: check out a branch first.`);
	const problems = await unpublishedWork(repoTop, branch);
	if (problems.length > 0)
		throw new MoveError(
			"unpublished_changes",
			[`The target must clone ${repoTop}, which has work that is not on origin.`, ...problems].join("\n"),
		);
	const gitDir = await git(["-C", repoTop, "rev-parse", "--absolute-git-dir"]);
	const commonDir = await git(["-C", repoTop, "rev-parse", "--path-format=absolute", "--git-common-dir"]);
	if (!gitDir.ok || !commonDir.ok) throw new MoveError("git_failed", `Cannot read the git directory of ${repoTop}`);
	if (gitDir.stdout === commonDir.stdout) return { action: "clone", origin: origin.stdout, branch, repoPath: repoTop };
	if (basename(commonDir.stdout) !== ".git")
		throw new MoveError("bare_repository", `The worktree ${repoTop} belongs to a bare repository.`);
	return {
		action: "worktree",
		origin: origin.stdout,
		branch,
		repoPath: dirname(commonDir.stdout),
		worktreePath: repoTop,
	};
}

/**
 * Test seam: `PI_SERVER_MOVE_TARGET_ROOT` puts every folder the target checks or makes under that root, so a test
 * with both servers on one disk can see a folder as missing on the target.
 */
export function targetFolder(path: string): string {
	const root = process.env.PI_SERVER_MOVE_TARGET_ROOT;
	return root ? join(root, path) : path;
}

async function runGit(args: string[]): Promise<void> {
	const result = await git(args);
	if (!result.ok) throw new MoveError("folder_failed", `git ${args.join(" ")} failed: ${result.stderr}`);
}

/** Carries out a folder plan on the target machine; returns what it did, for the user. */
export async function prepareFolder(cwd: string, plan: FolderPlan): Promise<string> {
	const folder = targetFolder(cwd);
	if (plan.action === "existing") return `Uses the existing folder ${cwd}.`;
	if (plan.action === "create") {
		mkdirSync(folder, { recursive: true });
		return `Created ${cwd}; the folder is empty.`;
	}
	const repo = targetFolder(plan.repoPath);
	if (plan.action === "clone") {
		mkdirSync(dirname(repo), { recursive: true });
		await runGit(["clone", "--branch", plan.branch, "--", plan.origin, repo]);
	} else {
		if (existsSync(repo)) await runGit(["-C", repo, "fetch", "origin"]);
		else {
			mkdirSync(dirname(repo), { recursive: true });
			await runGit(["clone", "--", plan.origin, repo]);
		}
		mkdirSync(dirname(targetFolder(plan.worktreePath)), { recursive: true });
		await runGit(["-C", repo, "worktree", "add", targetFolder(plan.worktreePath), plan.branch]);
	}
	if (!isDirectory(folder))
		throw new MoveError("folder_failed", `${cwd} is not in the ${plan.action === "clone" ? "clone" : "worktree"}.`);
	return plan.action === "clone"
		? `Cloned ${plan.origin} to ${plan.repoPath} on branch ${plan.branch}.`
		: `Added the worktree ${plan.worktreePath} on branch ${plan.branch} to ${plan.repoPath}.`;
}
