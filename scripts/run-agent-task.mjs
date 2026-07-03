#!/usr/bin/env node

/**
 * Agent Task Runner
 * 
 * 用法：node scripts/run-agent-task.mjs <task-id> [options]
 * 
 * 任務類型：
 *   deep-research  — 使用 Codex CLI 執行深度研究
 *   process-inbox  — 整理 Inbox 筆記
 *   vault-health   — 掃描 Vault 健康度
 *   auto-tag       — 自動標籤筆記
 *   weekly-report  — 生成週報
 *   sync-github    — 同步 GitHub 通知
 * 
 * Streaming：透過 stdout 輸出 SSE 格式事件
 */

import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, existsSync, appendFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const VAULT_DIR = process.env.OBSIDIAN_VAULT || "/Users/johnny/Documents/Obsidian Vault";
const CACHE_DIR = join(VAULT_DIR, "dashboard", "cache");

if (!existsSync(CACHE_DIR)) {
	mkdirSync(CACHE_DIR, { recursive: true });
}

const taskId = process.argv[2];
if (!taskId) {
	console.error("Usage: node run-agent-task.mjs <task-id>");
	process.exit(1);
}

// ===== Task definitions =====

const TASKS = {
	"deep-research": {
		label: "🔬 Deep Research",
		prompt: "使用 deep-research skill，研究今天最新的 AI Agent 趨勢，輸出結構化 Markdown 報告到 Reports/ 目錄",
		script: "claude",
		args: [],
		outputPath: join(VAULT_DIR, "output", "deep-research.md"),
	},
	"process-inbox": {
		label: "📥 Process Inbox",
		prompt: "掃描 raw/ 目錄中的所有未處理筆記，為它們添加 frontmatter 並分類歸檔到 wiki/",
		script: "codex",
		args: ["exec", "scan raw/ directory, add frontmatter to notes without it, categorize and move to wiki/"],
		outputPath: join(VAULT_DIR, "output", "inbox-result.md"),
	},
	"vault-health": {
		label: "🔍 Vault Health",
		prompt: "掃描整個 Vault（raw/ → wiki/），檢查缺失 frontmatter 的筆記、斷開的連結、重複內容，輸出健康度報告",
		script: "codex",
		args: ["exec", "scan vault for: notes without frontmatter, broken links, duplicate content. Output health report as markdown"],
		outputPath: join(VAULT_DIR, "output", "vault-health.md"),
	},
	"auto-tag": {
		label: "🏷️ Auto-Tag Notes",
		prompt: "掃描 raw/ 中最近修改但缺少標籤的筆記，根據內容自動建議標籤並移動到 wiki/",
		script: "codex",
		args: ["exec", "scan recently modified notes that have no tags, suggest tags based on content"],
		outputPath: join(VAULT_DIR, "output", "auto-tag-result.md"),
	},
	"weekly-report": {
		label: "📊 Weekly Report",
		prompt: "總結本週 Vault 變更：新增筆記、修改內容、任務完成情況、Agent 運行統計",
		script: "claude",
		args: [],
		outputPath: join(VAULT_DIR, "output", "weekly-report.md"),
	},
	"sync-github": {
		label: "🔄 Sync GitHub",
		prompt: "獲取最新的 GitHub 通知和 AI Agent trending 倉庫，更新 dashboard/cache/github-feed.json",
		script: "codex",
		args: ["exec", "fetch latest GitHub notifications and trending repos, save to cache"],
		outputPath: join(VAULT_DIR, "output", "github-sync-result.md"),
	},
};

// ===== Runner Logic =====

async function run() {
	const task = TASKS[taskId];
	if (!task) {
		console.error(`Unknown task: ${taskId}`);
		process.exit(1);
	}

	// 寫入任務狀態（開始）
	const statusFile = join(CACHE_DIR, "agent-status.json");
	const status = {
		activeTask: taskId,
		label: task.label,
		status: "running",
		startedAt: Date.now(),
		outputPath: task.outputPath,
	};
	writeFileSync(statusFile, JSON.stringify(status, null, 2));

	// 確保輸出目錄存在
	mkdirSync(dirname(task.outputPath), { recursive: true });

	// SSE: 開始事件
	console.log(`data: ${JSON.stringify({ type: "start", taskId, label: task.label })}\n`);

	try {
		// 根據任務腳本選擇執行方式
		if (task.script === "claude") {
			await runClaude(task);
		} else if (task.script === "codex") {
			await runCodex(task);
		}

		// SSE: 完成事件
		console.log(`data: ${JSON.stringify({ type: "complete", taskId, outputPath: task.outputPath })}\n`);

		// 更新狀態
		status.status = "completed";
		status.completedAt = Date.now();
		writeFileSync(statusFile, JSON.stringify(status, null, 2));

	} catch (err) {
		console.log(`data: ${JSON.stringify({ type: "error", taskId, error: err.message })}\n`);
		status.status = "error";
		status.error = err.message;
		writeFileSync(statusFile, JSON.stringify(status, null, 2));
	}
}

async function runClaude(task) {
	return new Promise((resolve, reject) => {
		const child = spawn("claude", [
			"-p", task.prompt,
			"--output", task.outputPath,
			"--dangerously-skip-permissions",
		], {
			stdio: ["ignore", "pipe", "pipe"],
		});

		let output = "";
		child.stdout.on("data", (chunk) => {
			const text = chunk.toString();
			output += text;
			appendFileSync(task.outputPath, text);
			// SSE: 串流文字
			console.log(`data: ${JSON.stringify({ type: "stream", content: text })}\n`);
		});

		child.stderr.on("data", (chunk) => {
			// SSE: 進度訊息
			const text = chunk.toString();
			console.log(`data: ${JSON.stringify({ type: "progress", message: text })}\n`);
		});

		child.on("close", (code) => {
			if (code === 0) resolve();
			else reject(new Error(`claude exited with code ${code}`));
		});
		child.on("error", reject);
	});
}

async function runCodex(task) {
	return new Promise((resolve, reject) => {
		const child = spawn("codex", [
			...task.args,
			"--output", task.outputPath,
		], {
			stdio: ["ignore", "pipe", "pipe"],
		});

		child.stdout.on("data", (chunk) => {
			const text = chunk.toString();
			appendFileSync(task.outputPath, text);
			console.log(`data: ${JSON.stringify({ type: "stream", content: text })}\n`);
		});

		child.stderr.on("data", (chunk) => {
			console.log(`data: ${JSON.stringify({ type: "progress", message: chunk.toString() })}\n`);
		});

		child.on("close", (code) => {
			if (code === 0) resolve();
			else reject(new Error(`codex exited with code ${code}`));
		});
		child.on("error", reject);
	});
}

run();
