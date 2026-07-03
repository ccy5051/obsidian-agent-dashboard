import { App, Notice } from "obsidian";
import { CacheManager } from "./cache-manager";

/** Agent 任務狀態 */
export interface AgentTaskStatus {
	activeTask: string | null;
	label: string;
	status: "idle" | "running" | "completed" | "error";
	startedAt: number | null;
	completedAt: number | null;
	outputPath: string | null;
	error: string | null;
}

/** Log entry */
export interface AgentLogEntry {
	timestamp: number;
	taskId: string;
	label: string;
	status: "ok" | "info" | "warn" | "err";
	message: string;
}

/**
 * Agent Runner
 * 
 * 管理 Dashboard 上所有 Agent 任務的生命週期。
 * 採用 file-based 通訊：寫入任務請求至 cache，由外部腳本（run-agent-task.mjs）輪詢執行。
 * 
 * 流程：
 *   Dashboard 按鈕 → Plugin 寫入 action JSON → Node Script 輪詢執行 → Codex/Claude CLI
 *   → 輸出 Markdown → 寫回 Vault → 更新 status JSON → Dashboard 讀取狀態刷新
 */
export class AgentRunner {
	private cache: CacheManager;
	private logs: AgentLogEntry[] = [];
	private status: AgentTaskStatus = {
		activeTask: null,
		label: "",
		status: "idle",
		startedAt: null,
		completedAt: null,
		outputPath: null,
		error: null,
	};
	private onUpdate: (() => void) | null = null;
	private pollTimer: number | null = null;

	constructor(app: App, cachePath: string) {
		this.cache = new CacheManager(app, cachePath);
	}

	setOnUpdate(cb: () => void) {
		this.onUpdate = cb;
	}

	getStatus(): AgentTaskStatus {
		return { ...this.status };
	}

	getLogs(): AgentLogEntry[] {
		return [...this.logs];
	}

	/** 開始輪詢外部腳本的執行結果 */
	startPolling(intervalMs = 3000) {
		if (this.pollTimer !== null) return;
		this.pollTimer = window.setInterval(() => this.pollStatus(), intervalMs);
	}

	stopPolling() {
		if (this.pollTimer !== null) {
			clearInterval(this.pollTimer);
			this.pollTimer = null;
		}
	}

	/** 輪詢 agent-status.json 更新 */
	private async pollStatus() {
		const data = await this.cache.get<{
			activeTask: string;
			label: string;
			status: string;
			startedAt?: number;
			completedAt?: number;
			outputPath?: string;
			error?: string;
		}>("agent-status");

		if (!data) return;

		// 只處理狀態為 completed 或 error 的更新
		if (data.status === "completed" && this.status.status === "running") {
			this.status.status = "completed";
			this.status.completedAt = data.completedAt || Date.now();
			this.status.outputPath = data.outputPath || null;
			this.addLog("ok", data.activeTask, data.label, `${data.label} completed`);
			new Notice(`✅ ${data.label} completed`);
			this.notify();
		} else if (data.status === "error" && this.status.status === "running") {
			this.status.status = "error";
			this.status.error = data.error || "Unknown error";
			this.addLog("err", data.activeTask, data.label, data.error || "Unknown error");
			new Notice(`❌ ${data.label} failed`);
			this.notify();
		}
	}

	/** 執行 Agent 任務 */
	async run(taskId: string): Promise<void> {
		if (this.status.status === "running") {
			new Notice("⚠️ Another task is already running");
			return;
		}

		const LABELS: Record<string, string> = {
			"deep-research": "🔬 Deep Research",
			"process-inbox": "📥 Process Inbox",
			"vault-health": "🔍 Vault Health",
			"auto-tag": "🏷️ Auto-Tag Notes",
			"weekly-report": "📊 Weekly Report",
			"sync-github": "🔄 Sync GitHub",
		};

		const label = LABELS[taskId] || taskId;

		// 更新狀態
		this.status = {
			activeTask: taskId,
			label,
			status: "running",
			startedAt: Date.now(),
			completedAt: null,
			outputPath: null,
			error: null,
		};
		this.addLog("info", taskId, label, `Starting ${label}…`);

		try {
			// 寫入動作請求（供外部腳本讀取）
			await this.cache.set("agent-action", {
				taskId,
				timestamp: Date.now(),
				status: "requested",
			});
			this.addLog("info", taskId, label, `Request written to cache/agent-action.json`);
			this.notify();
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			this.status.status = "error";
			this.status.error = msg;
			this.addLog("err", taskId, label, msg);
			this.notify();
		}
	}

	private addLog(
		status: AgentLogEntry["status"],
		taskId: string,
		label: string,
		message: string
	) {
		this.logs.unshift({
			timestamp: Date.now(),
			taskId,
			label,
			status,
			message,
		});
		if (this.logs.length > 50) this.logs.pop();
	}

	private notify() {
		if (this.onUpdate) this.onUpdate();
	}
}
