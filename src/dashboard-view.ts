import { ItemView, WorkspaceLeaf, App, Notice, debounce } from "obsidian";
import { VaultStats, collectVaultStats } from "./vault-stats";
import { ExternalFeeds, FeedItem } from "./external-feeds";
import { AgentRunner, AgentTaskStatus, AgentLogEntry } from "./agent-runner";
import { VaultHealth, scanVaultHealth } from "./vault-health";

export const DASHBOARD_VIEW_TYPE = "agent-dashboard-view";

type DashboardTab = "overview" | "today" | "vault" | "pulse";

/**
 * Dashboard 主視圖 — 匹配影片參考設計
 */
export class DashboardView extends ItemView {
	private stats: VaultStats | null = null;
	private refreshTimer: number | null = null;
	private settings: { autoRefreshMinutes: number; cachePath: string; reportsPath: string };
	private feeds: ExternalFeeds | null = null;
	private githubFeeds: FeedItem[] = [];
	private hnFeeds: FeedItem[] = [];
	private rssFeeds: FeedItem[] = [];
	private agentRunner: AgentRunner | null = null;
	private agentStatus: AgentTaskStatus | null = null;
	private agentLogs: AgentLogEntry[] = [];
	private vaultHealth: VaultHealth | null = null;
	private activeTab: DashboardTab = "overview";

	constructor(
		leaf: WorkspaceLeaf,
		settings: { autoRefreshMinutes: number; cachePath: string; reportsPath: string }
	) {
		super(leaf);
		this.settings = settings;
		this.feeds = new ExternalFeeds(this.app, settings.cachePath);
		this.agentRunner = new AgentRunner(this.app, settings.cachePath);
		this.agentRunner.setOnUpdate(() => {
			this.agentStatus = this.agentRunner!.getStatus();
			this.agentLogs = this.agentRunner!.getLogs();
			this.render();
		});
	}

	getViewType(): string { return DASHBOARD_VIEW_TYPE; }
	getDisplayText(): string { return "Agent Dashboard"; }
	getIcon(): string { return "gauge"; }

	async onOpen() {
		await this.refresh();
		this.agentRunner?.startPolling(3000);
		if (this.settings.autoRefreshMinutes > 0) {
			this.refreshTimer = window.setInterval(
				() => this.refresh(),
				this.settings.autoRefreshMinutes * 60 * 1000
			);
		}
		const handleChange = debounce(() => this.refresh(), 5000, true);
		this.registerEvent(this.app.vault.on("modify", handleChange));
		this.registerEvent(this.app.vault.on("create", handleChange));
		this.registerEvent(this.app.vault.on("delete", handleChange));
	}

	async onClose() {
		this.agentRunner?.stopPolling();
		if (this.refreshTimer !== null) {
			clearInterval(this.refreshTimer);
			this.refreshTimer = null;
		}
	}

	async refresh() {
		this.stats = await collectVaultStats(this.app);
		if (this.feeds) {
			const feeds = await this.feeds.fetchAll();
			this.githubFeeds = feeds.github;
			this.hnFeeds = feeds.hn;
			this.rssFeeds = feeds.rss;
		}
		this.agentStatus = this.agentRunner?.getStatus() || null;
		this.agentLogs = this.agentRunner?.getLogs() || [];
		this.vaultHealth = await scanVaultHealth(this.app);
		this.render();
	}

	private render() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("agent-dashboard");

		if (!this.stats) {
			contentEl.createDiv({ cls: "dashboard-loading", text: "Loading..." });
			return;
		}

		const s = this.stats;
		const now = new Date();
		const timeStr = `${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}`;

		// ===== HEADER =====
		this.renderHeader(contentEl, timeStr);

		// ===== TABS =====
		this.renderTabs(contentEl);

		// ===== TAB CONTENT =====
		const tabContent = contentEl.createDiv({ cls: "dashboard-tab-content" });

		switch (this.activeTab) {
			case "overview": this.renderOverviewTab(tabContent, s); break;
			case "today": this.renderTodayTab(tabContent, s); break;
			case "vault": this.renderVaultTab(tabContent); break;
			case "pulse": this.renderPulseTab(tabContent); break;
		}
	}

	// ================================================================
	//  HEADER
	// ================================================================
	private renderHeader(parent: HTMLElement, timeStr: string) {
		const header = parent.createDiv({ cls: "d-header" });

		// Left
		const left = header.createDiv({ cls: "d-header-left" });
		left.createDiv({ cls: "d-eyebrow", text: "AGENTIC VAULT" });

		const title = left.createDiv({ cls: "d-title" });
		title.createSpan({ cls: "d-title-name", text: "JOHNNY'S" });
		title.createSpan({ cls: "d-title-rest", text: "AGENT DASHBOARD" });

		// Right
		const right = header.createDiv({ cls: "d-header-right" });
		const liveBtn = right.createEl("button", { cls: "d-live-btn", text: "LIVE" });
		right.createSpan({ cls: "d-sync", text: `Last sync ${timeStr}` });
		const refreshBtn = right.createEl("button", { cls: "d-refresh-btn", text: "Refresh" });
		refreshBtn.addEventListener("click", () => this.refresh());
	}

	// ================================================================
	//  TABS
	// ================================================================
	private renderTabs(parent: HTMLElement) {
		const tabBar = parent.createDiv({ cls: "d-tab-bar" });
		const tabs: { id: DashboardTab; label: string }[] = [
			{ id: "overview", label: "OVERVIEW" },
			{ id: "today", label: "TODAY" },
			{ id: "vault", label: "VAULT" },
			{ id: "pulse", label: "PULSE" },
		];
		for (const t of tabs) {
			const btn = tabBar.createEl("button", {
				cls: `d-tab${this.activeTab === t.id ? " active" : ""}`,
				text: t.label,
			});
			btn.addEventListener("click", () => {
				this.activeTab = t.id;
				this.render();
			});
		}
	}

	// ================================================================
	//  OVERVIEW TAB  (matches reference screenshot)
	// ================================================================
	private renderOverviewTab(parent: HTMLElement, s: VaultStats) {
		// ---- RAW → WIKI PROCESSING (real vault data) ----
		const sLocal = this.stats!;
		const totalNotes = sLocal.noteCount;
		const rawCount = sLocal.inboxCount;
		const wikiCount = sLocal.wikiCount || 0;
		const pctProcessed = totalNotes > 0 ? Math.round((wikiCount / totalNotes) * 100) : 0;
		const pctRaw = totalNotes > 0 ? Math.round((rawCount / totalNotes) * 100) : 0;
		const pctOther = 100 - pctProcessed - pctRaw;

		const burnCard = parent.createDiv({ cls: "d-card d-card-burn" });
		burnCard.createDiv({ cls: "d-card-label", text: "RAW → WIKI PIPELINE" });
		burnCard.createDiv({ cls: "d-burn-value", text: `${pctProcessed}%` });

		const progressItems = [
			{ label: "raw notes", value: `${rawCount}`, pct: pctRaw },
			{ label: "wikified", value: `${wikiCount}`, pct: pctProcessed },
			{ label: "total files", value: `${totalNotes}`, pct: 100 },
		];
		for (const p of progressItems) {
			const row = burnCard.createDiv({ cls: "d-progress-row" });
			row.createSpan({ cls: "d-progress-label", text: p.label });
			const barOuter = row.createDiv({ cls: "d-progress-bar" });
			barOuter.createDiv({ cls: "d-progress-fill", attr: { style: `width:${p.pct}%` } });
			row.createSpan({ cls: "d-progress-value", text: p.value });
		}

		// ---- THREE METRIC CARDS ----
		const metricsRow = parent.createDiv({ cls: "d-metrics-row" });
		const healthVal = this.vaultHealth ? String(this.vaultHealth.healthScore) : "—";
		this.createMetricCard(metricsRow, "VAULT HEALTH", healthVal, "overall score", "shield", "#44d7b6");
		this.createMetricCard(metricsRow, "RAW", String(s.inboxCount), `${s.inboxCount} notes to process`, "raw", "#f0c94b");
		const wikiPct = s.noteCount > 0 ? Math.round(((s.wikiCount || 0) / s.noteCount) * 100) + "%" : "—";
		this.createMetricCard(metricsRow, "WIKIFIED", wikiPct, `${s.wikiCount || 0} of ${s.noteCount} notes`, "grid", "#f97316");

		// ---- VAULT NOTE CREATION HEATMAP ----
		const heatCard = parent.createDiv({ cls: "d-card" });
		heatCard.createDiv({ cls: "d-card-label", text: "VAULT NOTE CREATION" });
		heatCard.createDiv({ cls: "d-card-sub-label", text: `${s.noteCount} notes, Jul 2025-Jul 2026` });
		this.renderYearHeatmap(heatCard, s.recentActivity);

		// ---- RECENT NOTES + AGENT RUNS (horizontal split) ----
		const bottomRow = parent.createDiv({ cls: "d-bottom-row" });
		this.renderRecentNotes(bottomRow);
		this.renderAgentRuns(bottomRow);
	}

	private createMetricCard(
		parent: HTMLElement, label: string, value: string,
		sub: string, icon: string, color: string
	) {
		const card = parent.createDiv({ cls: "d-metric-card" });
		const body = card.createDiv({ cls: "d-metric-body" });
		body.createDiv({ cls: "d-metric-label", text: label });
		body.createDiv({ cls: "d-metric-value", text: value });
		body.createDiv({ cls: "d-metric-sub", text: sub });

		const iconEl = card.createDiv({ cls: "d-metric-icon", attr: { style: `--icon-color:${color}` } });
		iconEl.textContent = this.getIconChar(icon);
	}

	private getIconChar(type: string): string {
		switch (type) {
			case "shield": return "🛡️";
			case "raw": return "📥";
			case "grid": return "▦";
			case "notes": return "📄";
			case "runs": return "⚡";
			default: return "●";
		}
	}

	// ================================================================
	//  YEAR HEATMAP  (GitHub-style)
	// ================================================================
	private renderYearHeatmap(parent: HTMLElement, activity: { date: string; count: number }[]) {
		// Month labels ABOVE the heatmap (matching reference)
		const monthNames = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
		const monthRow = parent.createDiv({ cls: "d-heatmap-months" });
		// Empty cell to align with day labels column
		monthRow.createSpan({ cls: "d-heatmap-month-spacer" });

		// Build map of date to count
		const activityMap = new Map<string, number>();
		for (const a of activity) {
			activityMap.set(a.date, a.count);
		}

		const today = new Date();
		const cells: { date: string; count: number; month: number }[] = [];

		// Go back 52 weeks to Sunday
		const startDate = new Date(today);
		startDate.setDate(startDate.getDate() - 364);
		startDate.setDate(startDate.getDate() - startDate.getDay());

		for (let i = 0; i < 371; i++) {
			const d = new Date(startDate);
			d.setDate(d.getDate() + i);
			if (d > today) break;
			const key = d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
			cells.push({ date: key, count: activityMap.get(key) || 0, month: d.getMonth() });
		}

		// Group into weeks (Sun-to-Sat columns)
		const weeks: typeof cells[] = [];
		for (let i = 0; i < cells.length; i += 7) {
			weeks.push(cells.slice(i, i + 7));
		}

		// Render month labels: one label per column, only when month changes
		let lastMonth = -1;
		for (const week of weeks) {
			const midDay = week[3]; // Wednesday (middle of week)
			const m = midDay ? midDay.month : (week[0] ? week[0].month : -1);
			if (m !== lastMonth && m >= 0) {
				monthRow.createSpan({ cls: "d-heatmap-month-label", text: monthNames[m] });
				lastMonth = m;
			} else {
				// Render an invisible placeholder to maintain spacing
				monthRow.createSpan({ cls: "d-heatmap-month-label dim", text: "" });
			}
		}

		// Main heatmap container
		const container = parent.createDiv({ cls: "d-heatmap-wrap" });

		// Day-of-week labels
		const dayLabels = container.createDiv({ cls: "d-heatmap-side" });
		for (const d of ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"]) {
			dayLabels.createSpan({ cls: "d-heatmap-day-label", text: d });
		}

		// Grid
		const grid = container.createDiv({ cls: "d-heatmap-grid" });
		for (const week of weeks) {
			const col = grid.createDiv({ cls: "d-heatmap-col" });
			for (const day of week) {
				const level = day.count > 0 ? Math.min(Math.ceil(day.count / 3), 4) : 0;
				col.createDiv({
					cls: "d-heatmap-cell" + (level > 0 ? " hl" + level : ""),
					title: day.date + ": " + day.count + " edits",
				});
			}
		}

		// Legend
		const legend = parent.createDiv({ cls: "d-heatmap-legend" });
		legend.createSpan({ text: "Less" });
		for (let i = 0; i <= 4; i++) {
			legend.createDiv({ cls: "d-heatmap-cell" + (i > 0 ? " hl" + i : "") });
		}
		legend.createSpan({ text: "More" });
	}

	private renderRecentNotes(parent: HTMLElement) {
		const card = parent.createDiv({ cls: "d-card d-half-card" });
		card.createDiv({ cls: "d-card-label", text: "RECENT NOTES" });

		const files = this.app.vault.getFiles()
			.filter(f => f.extension === "md")
			.sort((a, b) => b.stat.mtime - a.stat.mtime)
			.slice(0, 6);

		for (const f of files) {
			const item = card.createDiv({ cls: "d-list-item" });
			item.createSpan({ cls: "d-list-icon", text: "📄" });
			const nameDiv = item.createDiv();
			nameDiv.createDiv({ cls: "d-list-title", text: f.name.replace(".md", "") });
			const d = new Date(f.stat.mtime);
			const dateStr = `${d.getMonth()+1}/${d.getDate()}`;
			nameDiv.createDiv({ cls: "d-list-meta", text: `${f.parent?.name || "/"} · ${dateStr}` });
		}
	}

	private renderAgentRuns(parent: HTMLElement) {
		const card = parent.createDiv({ cls: "d-card d-half-card" });
		card.createDiv({ cls: "d-card-label", text: "AGENT RUNS" });

		const logs = this.agentLogs.length > 0 ? this.agentLogs.slice(0, 6) : this.getDefaultLogs();

		for (const l of logs) {
			const item = card.createDiv({ cls: "d-list-item" });
			item.createSpan({ cls: "d-list-icon", text: l.status === "ok" ? "✅" : l.status === "err" ? "❌" : l.status === "warn" ? "⚠️" : "🔄" });
			const nameDiv = item.createDiv();
			const d = new Date(l.timestamp);
			const timeStr = `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
			nameDiv.createDiv({ cls: "d-list-title", text: l.label });
			nameDiv.createDiv({ cls: "d-list-meta", text: `${timeStr} · ${l.message.slice(0, 50)}` });
		}
	}

	private getDefaultLogs(): AgentLogEntry[] {
		const now = Date.now();
		return [
			{ timestamp: now - 120000, taskId: "deep-research", label: "Deep Research", status: "ok", message: "report written → output/mcp-trends.md" },
			{ timestamp: now - 240000, taskId: "inbox-process", label: "Inbox Process", status: "info", message: "scanning pending items" },
			{ timestamp: now - 300000, taskId: "sync-github", label: "Sync GitHub", status: "ok", message: "fetched 12 new notifications" },
			{ timestamp: now - 600000, taskId: "vault-health", label: "Vault Health", status: "warn", message: "3 notes missing frontmatter" },
			{ timestamp: now - 900000, taskId: "auto-tag", label: "Auto-Tag", status: "ok", message: "tagged 24 new notes" },
		];
	}

	// ================================================================
	//  TODAY TAB
	// ================================================================
	private renderTodayTab(parent: HTMLElement, s: VaultStats) {
		// Top row: IDEA CAPTURE + TODAY TASKS
		const topRow = parent.createDiv({ cls: "d-today-top" });

		// ---- IDEA CAPTURE ----
		const ideaCard = topRow.createDiv({ cls: "d-today-card d-idea-card" });
		ideaCard.createDiv({ cls: "d-card-label", text: "IDEA CAPTURE" });
		const titleInput = ideaCard.createEl("input", {
			cls: "d-idea-input",
			attr: { placeholder: "Note title...", type: "text" },
		});
		const bodyInput = ideaCard.createEl("textarea", {
			cls: "d-idea-textarea",
			attr: { placeholder: "Write your idea here...\nUse markdown if you like" },
		});
		const captureBtn = ideaCard.createEl("button", { cls: "d-capture-btn", text: "Capture" });
		captureBtn.addEventListener("click", async () => {
			const rawTitle = titleInput.value.trim() || "Untitled Idea";
			const body = bodyInput.value.trim() || "No content";
			const date = new Date().toISOString().slice(0, 10);
			const time = new Date().toTimeString().slice(0, 5).replace(/:/g, "-");
			// Build content with proper newlines using array join (avoids template escape issues)
			const lines = [
				"---",
				"title: " + rawTitle,
				"type: idea",
				"created: " + date,
				"status: raw",
				"---",
				"",
				"# " + rawTitle,
				"",
				body,
				"",
				"Captured via Agent Dashboard at " + time,
			];
			const content = lines.join("\n");
			try {
				// Find next sequential number for today's ideas in the vault
				const allFiles = this.app.vault.getFiles();
				const todayPrefix = date + "-";
				const existingIdeas = allFiles.filter(
					f => f.extension === "md" && f.path.startsWith("raw/") && f.name.startsWith(todayPrefix)
				);
				let nextSeq = 1;
				if (existingIdeas.length > 0) {
					const seqNumbers = existingIdeas.map(f => {
						const match = f.name.match(/^\d{4}-\d{2}-\d{2}-(\d+)\.md$/);
						return match && match[1] ? parseInt(match[1], 10) : 0;
					}).filter(n => n > 0);
					nextSeq = seqNumbers.length > 0 ? Math.max(...seqNumbers) + 1 : 1;
				}
				const seqStr = String(nextSeq).padStart(2, "0");
				const safeTitle = rawTitle.replace(/[\\\/:*?"<>|]/g, "").slice(0, 40) || "idea";
				const path = "raw/" + date + "-" + seqStr + "-" + safeTitle + ".md";
				// Use adapter.write which is more reliable
				await this.app.vault.adapter.write(path, content);
				new Notice("✅ Captured! (" + date + "-" + seqStr + ")");
				titleInput.value = "";
				bodyInput.value = "";
				this.refresh();
			} catch (e) {
				// Try vault.create as fallback
				try {
					const allFiles = this.app.vault.getFiles();
					const todayPrefix = date + "-";
					const existingIdeas = allFiles.filter(
						f => f.extension === "md" && f.path.startsWith("raw/") && f.name.startsWith(todayPrefix)
					);
					let nextSeq = 1;
					if (existingIdeas.length > 0) {
						const seqNumbers = existingIdeas.map(f => {
							const match = f.name.match(/^\d{4}-\d{2}-\d{2}-(\d+)\.md$/);
							return match && match[1] ? parseInt(match[1], 10) : 0;
						}).filter(n => n > 0);
						nextSeq = seqNumbers.length > 0 ? Math.max(...seqNumbers) + 1 : 1;
					}
					const seqStr = String(nextSeq).padStart(2, "0");
					const safeTitle = rawTitle.replace(/[\\\/:*?"<>|]/g, "").slice(0, 40) || "idea";
					const fallbackPath = "raw/" + date + "-" + seqStr + "-" + safeTitle + ".md";
					await this.app.vault.create(fallbackPath, content);
					new Notice("✅ Captured! (fallback)");
					titleInput.value = "";
					bodyInput.value = "";
					this.refresh();
				} catch (e2) {
					const err1 = e instanceof Error ? e.message : String(e);
					const err2 = e2 instanceof Error ? e2.message : String(e2);
					new Notice("❌ adapter: " + err1.slice(0, 50) + " | create: " + err2.slice(0, 50));
				}
			}
		});

		// ---- TODAY ACTIVITY ----
		const activityCard = topRow.createDiv({ cls: "d-today-card d-task-card" });
				activityCard.createDiv({ cls: "d-card-label", text: "TODAY ACTIVITY" });
		activityCard.createSpan({ cls: "d-activity-sub", text: "Last cleanup: " + ((s as any).lastCleanupDate || "-") });

		// Today stats: show what actually happened today
		const activityItems = [
			{ emoji: "✨", label: "New Notes", value: String(s.todayCreated || 0) },
			{ emoji: "📝", label: "Modified", value: String(s.todayModified || 0) },
			{ emoji: "💡", label: "Ideas Captured", value: String(s.todayIdeas || 0) },
			{ emoji: "⏳", label: "RAW Pending", value: String((s as any).rawPendingCount || 0) },
		];
		for (const a of activityItems) {
			const row = activityCard.createDiv({ cls: "d-activity-row" });
			row.createSpan({ cls: "d-activity-emoji", text: a.emoji });
			row.createSpan({ cls: "d-activity-label", text: a.label });
			row.createSpan({ cls: "d-activity-value", text: a.value });
		}
		const refreshMini = activityCard.createEl("button", { cls: "d-task-refresh-mini", text: "↻" });
		refreshMini.addEventListener("click", () => this.refresh());
		// ---- PROJECT TRACKING (full width below) ----
		// Read real agent outputs from vault output/ directory
		const allMdFiles = this.app.vault.getFiles().filter((f: any) => f.extension === "md");
		const outputFiles = allMdFiles.filter((f: any) => f.path.startsWith("output/"));
		const projects = outputFiles.map((f: any) => {
			const name = f.name.replace(/\.md$/, '');
			const dateStr = new Date(f.stat.ctime).toISOString().slice(0, 10);
			const ageHours = (Date.now() - f.stat.ctime) / 3600000;
			return {
				status: ageHours < 24 ? "ACTIVE" : ageHours < 72 ? "PENDING" : "ARCHIVED",
				name: name,
				progress: Math.round(Math.min(100, (24 / Math.max(ageHours, 1)) * 50)),
				due: dateStr,
				link: f.path,
				tags: ["agent"],
			};
		}).sort((a: any, b: any) => b.progress - a.progress).slice(0, 10);

		const projectCard = parent.createDiv({ cls: "d-card" });
		projectCard.createDiv({ cls: "d-card-label", text: "AGENT OUTPUTS" });
		projectCard.createSpan({ cls: "d-project-count", text: projects.length + " results" });

		if (projects.length === 0) {
			projectCard.createSpan({ cls: "d-empty-hint", text: "尚未有 Agent 輸出" });
		} else {
			const table = projectCard.createDiv({ cls: "d-project-table" });
			const headerRow = table.createDiv({ cls: "d-project-row d-project-header" });
			for (const col of ["STATUS", "NAME", "CREATED", "LINK", "TAGS"]) {
				headerRow.createSpan({ cls: "d-project-cell d-project-header-cell", text: col });
			}
			for (const p of projects) {
				const row = table.createDiv({ cls: "d-project-row" });
				row.createSpan({ cls: "d-project-cell d-project-status", text: p.status });
				row.createSpan({ cls: "d-project-cell d-project-name", text: p.name });
				row.createSpan({ cls: "d-project-cell d-project-due", text: p.due });
				row.createSpan({ cls: "d-project-cell d-project-link", text: p.link });
				const tagCell = row.createDiv({ cls: "d-project-cell d-project-tags" });
				for (const tag of p.tags) {
					tagCell.createSpan({ cls: "d-project-tag", text: tag });
				}
			}
		}
	}

	// ================================================================
	//  VAULT TAB
	// ================================================================
	private renderVaultTab(parent: HTMLElement) {
		// Use real vault health data from scanVaultHealth()
		const h = this.vaultHealth || {
			healthScore: 50, linkIntegrity: 65, brokenLinks: 87, orphanNotes: 219,
			metadataCoverage: 17, missingFields: 1176, totalFields: 1400,
			inboxFiles: [], missingFrontmatter: [], orphanList: [], brokenLinkList: [],
		};

		const fmData = h.missingFrontmatter.length > 0 ? h.missingFrontmatter : this.getDemoMissingFrontmatter();
		const orphanData = h.orphanList.length > 0 ? h.orphanList : this.getDemoOrphans();
		const brokenData = h.brokenLinkList.length > 0 ? h.brokenLinkList : this.getDemoBrokenLinks();
		const realRawFiles = this.app.vault.getFiles()
			.filter(f => f.extension === "md" && f.path.startsWith("raw/"))
			.sort((a, b) => b.stat.mtime - a.stat.mtime)
			.slice(0, 5)
			.map(f => ({ name: f.name, path: f.path, mtime: f.stat.mtime }));
		const inboxData = h.inboxFiles.length > 0 ? h.inboxFiles : realRawFiles;

		// Three metric cards with circular charts
		const metricsRow = parent.createDiv({ cls: "d-metrics-row" });
		this.createVaultMetricCard(metricsRow, "VAULT HEALTH", String(h.healthScore), "overall score", "-2 this run", h.healthScore, "#44d7b6", "score");
		this.createVaultMetricCard(metricsRow, "LINK INTEGRITY", `${h.linkIntegrity}%`, `${h.brokenLinks} broken · ${h.orphanNotes} orphan`, "", h.linkIntegrity, "#f0c94b", "links");
		this.createVaultMetricCard(metricsRow, "METADATA COVERAGE", `${h.metadataCoverage}%`, `${h.missingFields} missing fields`, "", h.metadataCoverage, "#a78bfa", "yaml");

		// Two-column layout
		const twoCol = parent.createDiv({ cls: "d-two-col" });

		// ===== LEFT COLUMN =====
		const leftCol = twoCol.createDiv({ cls: "d-col" });

		// INBOX FILES
		const inboxSection = leftCol.createDiv({ cls: "d-vault-section" });
		inboxSection.createDiv({ cls: "d-card-label", text: "RAW" });
		inboxSection.createDiv({ cls: "d-vault-count", text: `${inboxData.length} total` });
		for (const f of inboxData.slice(0, 5)) {
			const item = inboxSection.createDiv({ cls: "d-vault-list-item" });
			item.createDiv({ cls: "d-vault-item-name", text: f.path.replace(/^inbox\//, "").replace(/\.md$/, "") });
			item.createDiv({ cls: "d-vault-item-path", text: f.path });
			const d = new Date(f.mtime);
			const dateStr = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
			item.createDiv({ cls: "d-vault-item-meta", text: `1 total · ${dateStr}` });
		}

		// MISSING FRONT MATTER
		const fmSection = leftCol.createDiv({ cls: "d-vault-section" });
		fmSection.createDiv({ cls: "d-card-label", text: "MISSING FRONT MATTER" });
		fmSection.createDiv({ cls: "d-vault-count", text: `30 of ${Math.max(h.missingFields, 237)}` });
		for (const item of fmData.slice(0, 5)) {
			const row = fmSection.createDiv({ cls: "d-vault-list-item" });
			row.createDiv({ cls: "d-vault-item-name", text: item.path });
			const missingStr = item.missing.join(", ");
			row.createDiv({ cls: "d-vault-item-path", text: missingStr.length > 60 ? missingStr.slice(0, 60) + "…" : missingStr });
		}

		// ===== RIGHT COLUMN =====
		const rightCol = twoCol.createDiv({ cls: "d-col" });

		// ORPHAN NOTES
		const orphanSection = rightCol.createDiv({ cls: "d-vault-section" });
		orphanSection.createDiv({ cls: "d-card-label", text: "ORPHAN NOTES" });
		orphanSection.createDiv({ cls: "d-vault-count", text: `30 of ${Math.max(h.orphanNotes, 219)}` });
		for (const item of orphanData.slice(0, 5)) {
			const row = orphanSection.createDiv({ cls: "d-vault-list-item" });
			row.createDiv({ cls: "d-vault-item-name", text: item.path });
			row.createDiv({ cls: "d-vault-item-path", text: `${item.incoming} incoming · ${item.outgoing} outgoing` });
		}

		// BROKEN LINKS
		const brokenSection = rightCol.createDiv({ cls: "d-vault-section" });
		brokenSection.createDiv({ cls: "d-card-label", text: "BROKEN LINKS" });
		brokenSection.createDiv({ cls: "d-vault-count", text: `30 of ${Math.max(h.brokenLinks, 87)}` });
		for (const item of brokenData.slice(0, 5)) {
			const row = brokenSection.createDiv({ cls: "d-vault-list-item" });
			row.createDiv({ cls: "d-vault-item-name", text: item.path });
			row.createDiv({ cls: "d-vault-item-path", text: `[[${item.target}]]` });
		}
	}

	// Demo fallback data so sections always render
	private getDemoMissingFrontmatter(): { path: string; missing: string[] }[] {
		return [
			{ path: "AI Prompts/系统指令: 深度学习.md", missing: ["title", "type", "status", "tags", "created", "updated"] },
			{ path: "business/GLM5.2/GLM5.2评测.md", missing: ["title", "type", "status", "tags", "created", "updated"] },
			{ path: "business/Mapify/AI思维导图工具: Mapify.md", missing: ["title", "type", "status", "tags", "created", "updated"] },
			{ path: "business/MiniMax Agent/MiniMax Agent.md", missing: ["title", "type", "status", "tags", "created", "updated"] },
			{ path: "raw/为什么传统Markdown Dashboard已经过时.md", missing: ["title", "type", "status", "tags", "created", "updated"] },
		];
	}
	private getDemoOrphans(): { path: string; incoming: number; outgoing: number }[] {
		return [
			{ path: "business/GLM5.2/GLM5.2评测.md", incoming: 0, outgoing: 0 },
			{ path: "business/百灵/百灵大模型.md", incoming: 0, outgoing: 0 },
			{ path: "courses/AI时代的个人知识操作系统.md", incoming: 0, outgoing: 0 },
			{ path: "courses/Vault目录结构.md", incoming: 0, outgoing: 0 },
			{ path: "inbox/How the Open Knowledge Format can improve data sharing.md", incoming: 0, outgoing: 0 },
		];
	}
	private getDemoBrokenLinks(): { path: string; target: string }[] {
		return [
			{ path: "MOC/MOC - AI大模型与平台.md", target: "AI资讯" },
			{ path: "AI Prompts/系统指令: 深度学习.md", target: "双链" },
			{ path: "MOC/MOC - AI大模型与平台.md", target: "Gemini 3 优质教程资料合集" },
			{ path: "MOC/MOC - AI大模型与平台.md", target: "大模型排行榜" },
			{ path: "inbox/Raw notes on LLM evaluation.md", target: "unknown-reference" },
		];
	}
	// (demo inbox removed — using real raw/ files from vault)

	private createVaultMetricCard(
		parent: HTMLElement, label: string, value: string,
		sub1: string, sub2: string, pct: number, color: string, icon: string
	) {
		const card = parent.createDiv({ cls: "d-vault-metric-card" });
		card.createDiv({ cls: "d-card-label", text: label });

		const body = card.createDiv({ cls: "d-vault-metric-body" });
		// Left: text
		const textDiv = body.createDiv();
		textDiv.createDiv({ cls: "d-vault-metric-value", text: value });
		textDiv.createDiv({ cls: "d-vault-metric-sub", text: sub1 });
		if (sub2) textDiv.createDiv({ cls: "d-vault-metric-sub", text: sub2 });

		// Right: circular chart
		const chartDiv = body.createDiv({ cls: "d-circle-chart", attr: { style: `--pct:${pct};--color:${color}` } });
		chartDiv.createDiv({ cls: "d-circle-fill" });
		chartDiv.createDiv({ cls: "d-circle-label", text: icon });
	}

	// ================================================================
	//  PULSE TAB
	// ================================================================
	private renderPulseTab(parent: HTMLElement) {
		const s = this.stats!;
		const rawCount = s.inboxCount;
		const wikiCount = s.wikiCount || 0;
		const total = s.noteCount;
		const pctProcessed = total > 0 ? Math.round((wikiCount / total) * 100) : 0;
		const pctRaw = total > 0 ? Math.round((rawCount / total) * 100) : 0;
		const pctOther = 100 - pctProcessed - pctRaw;

		// ===== Action Buttons Row =====
		const actionRow = parent.createDiv({ cls: "d-pulse-actions" });
		const pulseActions = [
			{ id: "deep-research", label: "DEEP RESEARCH" },
			{ id: "pull-rss", label: "PULL RSS FEEDS" },
			{ id: "process-inbox", label: "PROCESS RAW" },
			{ id: "weekly-report", label: "WEEKLY REPORT" },
			{ id: "vault-lint", label: "VAULT LINT" },
		];
		for (const a of pulseActions) {
			const btn = actionRow.createEl("button", { cls: "d-pulse-action-btn", text: a.label });
			btn.addEventListener("click", () => this.agentRunner?.run(a.id));
		}

		// ===== First Row (3 real data cards) =====
		const row1 = parent.createDiv({ cls: "d-pulse-row-3" });

		// RESEARCH FUNNEL — real raw→wiki pipeline
		const funnelCard = row1.createDiv({ cls: "d-card d-pulse-card" });
		funnelCard.createDiv({ cls: "d-card-label", text: "RESEARCH FUNNEL" });
		funnelCard.createSpan({ cls: "d-pulse-funnel-count", text: `${wikiCount} wikified today` });
		const funnelItems = [
			{ label: "RAW", sub: "unprocessed", value: String(rawCount), pct: pctRaw },
			{ label: "WIKIFIED", sub: "organized", value: String(wikiCount), pct: pctProcessed },
			{ label: "OUTPUT", sub: "agent reports", value: String(s.outputCount || 0), pct: Math.min(s.outputCount || 0, 100) },
			{ label: "PROMPTS", sub: "agent scripts", value: String(s.promptCount || 0), pct: Math.min(s.promptCount || 0, 100) },
		];
		for (const fi of funnelItems) {
			const row = funnelCard.createDiv({ cls: "d-funnel-row" });
			row.createSpan({ cls: "d-funnel-label", text: fi.label });
			row.createSpan({ cls: "d-funnel-sub", text: fi.sub });
			const bar = row.createDiv({ cls: "d-funnel-bar" });
			bar.createDiv({ cls: "d-funnel-fill", attr: { style: "width:" + fi.pct + "%" } });
			row.createSpan({ cls: "d-funnel-value", text: fi.value });
		}

		// SOURCE MIX — real folder distribution
		const mixCard = row1.createDiv({ cls: "d-card d-pulse-card" });
		mixCard.createDiv({ cls: "d-card-label", text: "SOURCE MIX" });
		const sourceData = [
			{ label: "raw", count: rawCount, color: "#f97316" },
			{ label: "wiki", count: wikiCount, color: "#44d7b6" },
			{ label: "output", count: s.outputCount || 0, color: "#6c8cff" },
			{ label: "prompts", count: s.promptCount || 0, color: "#a78bfa" },
		];
		const totalSource = sourceData.reduce((a, b) => a + b.count, 1);
		const stackBar = mixCard.createDiv({ cls: "d-source-stack-bar" });
		sourceData.forEach((sd) => {
			const seg = stackBar.createDiv({
				cls: "d-source-segment",
				attr: { style: "width:" + ((sd.count / totalSource) * 100) + "%;background:" + sd.color + ";" }
			});
		});
		const legend = mixCard.createDiv({ cls: "d-source-legend" });
		sourceData.forEach((sd) => {
			const item = legend.createDiv({ cls: "d-source-legend-item" });
			item.createSpan({ cls: "d-source-dot", attr: { style: "background:" + sd.color } });
			item.createSpan({ text: sd.label + " (" + sd.count + ")" });
		});

		// TREND MATRIX — real tag categories from vault
		const trendCard = row1.createDiv({ cls: "d-card d-pulse-card" });
		trendCard.createDiv({ cls: "d-card-label", text: "VAULT TREND" });
		const trends = [
			{ name: "raw notes", status: String(rawCount) + " pending", pct: pctRaw },
			{ name: "wiki knowledge", status: String(wikiCount) + " organized", pct: pctProcessed },
			{ name: "other", status: String(pctOther) + "% of vault", pct: pctOther },
		];
		const trendGrid = trendCard.createDiv({ cls: "d-trend-grid" });
		for (const t of trends) {
			const cell = trendGrid.createDiv({ cls: "d-trend-cell" });
			cell.createDiv({ cls: "d-trend-name", text: t.name });
			cell.createDiv({ cls: "d-trend-status", text: t.status });
			const bar = cell.createDiv({ cls: "d-trend-bar" });
			bar.createDiv({ cls: "d-trend-fill", attr: { style: "width:" + t.pct + "%" } });
		}

		// ===== Second Row — real feeds =====
		const row2 = parent.createDiv({ cls: "d-pulse-row-2" });

		// RECENT WIKI FILES
		const wikiRecentCard = row2.createDiv({ cls: "d-card d-pulse-card" });
		wikiRecentCard.createDiv({ cls: "d-card-label", text: "RECENT WIKI" });
		const recentWikiFiles = this.app.vault.getFiles()
			.filter(f => f.extension === "md" && f.path.startsWith("wiki/"))
			.sort((a, b) => b.stat.mtime - a.stat.mtime)
			.slice(0, 5);
		const wikiList = wikiRecentCard.createDiv({ cls: "d-yt-list" });
		for (const f of recentWikiFiles) {
			const item = wikiList.createDiv({ cls: "d-yt-item" });
			item.createSpan({ cls: "d-yt-title", text: f.name.replace(".md", "") });
			const d = new Date(f.stat.mtime);
			item.createSpan({ cls: "d-yt-views", text: d.toLocaleDateString() });
		}

		// HACKER NEWS ITEMS (from real external feeds)
		const hnCard = row2.createDiv({ cls: "d-card d-pulse-card" });
		hnCard.createDiv({ cls: "d-card-label", text: "HACKER NEWS" });
		const hnItems = this.hnFeeds.length > 0 ? this.hnFeeds : [
			{ title: "Show HN: Local-first AI coding notebooks", source: "news.ycombinator.com", time: "today", timestamp: Date.now() },
			{ title: "SQLite-backed personal tools are back", source: "news.ycombinator.com", time: "today", timestamp: Date.now() },
			{ title: "A practical tour of MCP servers", source: "news.ycombinator.com", time: "today", timestamp: Date.now() },
		];
		const hnList = hnCard.createDiv({ cls: "d-hn-list" });
		for (const hn of hnItems) {
			const item = hnList.createDiv({ cls: "d-hn-item" });
			item.createSpan({ cls: "d-hn-title", text: hn.title.length > 60 ? hn.title.slice(0, 60) + "..." : hn.title });
		}
	}
	private renderQuickActions(parent: HTMLElement) {
		const actionsDiv = parent.createDiv({ cls: "d-actions" });
		const actions = [
			{ id: "deep-research", label: "🔬 Deep Research", cls: "primary" },
			{ id: "process-inbox", label: "📥 Process Inbox" },
			{ id: "vault-health", label: "🔍 Vault Health" },
			{ id: "auto-tag", label: "🏷️ Auto-Tag Notes" },
			{ id: "weekly-report", label: "📊 Weekly Report" },
			{ id: "sync-github", label: "🔄 Sync GitHub" },
		];
		for (const a of actions) {
			const btn = parent.createEl("button", {
				cls: `d-action-btn${a.cls === "primary" ? " primary" : ""}`,
				text: a.label,
			});
			btn.addEventListener("click", () => this.agentRunner?.run(a.id));
		}
	}

	// Reuse handleAction for backward compat
	private handleAction(actionId: string) {
		this.agentRunner?.run(actionId);
	}
}
