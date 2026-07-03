import { App, TFile } from "obsidian";

/**
 * Vault 統計資料結構
 */
export interface VaultStats {
	noteCount: number;
	tagCount: number;
	tagList: string[];
	linkCount: number;
	resolvedPercent: number;
	attachmentCount: number;
	inboxCount: number;
	todayCreated: number;
	todayModified: number;
	todayIdeas: number;
	todayRawCreated: number;
	lastCleanupDate: string;
	rawPendingCount: number;
	todayRepairs: number;
	wikiCount: number;
	outputCount: number;
	todayTaskCount: number;
	promptCount: number;
	recentActivity: DailyActivity[];
}

export interface DailyActivity {
	date: string;
	count: number;
}

/**
 * 收集 Vault 統計資料
 */
export async function collectVaultStats(app: App): Promise<VaultStats> {
	const files = app.vault.getFiles();

	const markdownFiles = files.filter((f) => f.extension === "md");
	const attachments = files.filter(
		(f) =>
			!["md"].includes(f.extension) &&
			["png", "jpg", "jpeg", "gif", "svg", "pdf", "mp3", "wav", "zip"].includes(
				f.extension.toLowerCase()
			)
	);

	const tagSet = new Set<string>();
	let linkCount = 0;
	let inboxCount = 0;
	let todayIdeas = 0;
	let todayRawCreated = 0;
	let rawPendingCount = 0;
	let lastCleanupTs = 0;
	const today = new Date();
	const todayStr = today.toISOString().slice(0, 10);
	const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
	const todayEnd = todayStart + 86400000;

	// Find last cleanup date from wiki/ and output/ mtime
	for (const f of markdownFiles) {
		if (f.path.startsWith("wiki/") || f.path.startsWith("output/")) {
			if (f.stat.mtime > lastCleanupTs) lastCleanupTs = f.stat.mtime;
		}
	}
	const lastCleanupDate = lastCleanupTs > 0 ? new Date(lastCleanupTs).toISOString().slice(0, 10) : todayStr;

	for (const file of markdownFiles) {
		const cache = app.metadataCache.getFileCache(file);
		if (!cache) continue;

		// Tags
		if (cache.tags) {
			cache.tags.forEach((t) => tagSet.add(t.tag));
		}
		// Frontmatter tags
		if (cache.frontmatter?.tags) {
			const fmTags = cache.frontmatter.tags;
			if (Array.isArray(fmTags)) {
				fmTags.forEach((t: string) => tagSet.add(`#${t}`));
			} else if (typeof fmTags === "string") {
				fmTags.split(/[, ]+/).forEach((t: string) => tagSet.add(`#${t.trim()}`));
			}
		}

		// Links count
		if (cache.links) {
			linkCount += cache.links.length;
		}

		// Inbox = raw/ 目錄
		if (
			file.path.startsWith("raw/") ||
			(file.parent && file.parent.name === "raw")
		) {
			inboxCount++;
		}

		// Count raw files pending processing (created after last cleanup)
		if (file.path.startsWith("raw/") && file.stat.ctime > lastCleanupTs) {
			rawPendingCount++;
		}

		// Count raw files created today
		if (file.path.startsWith("raw/") && file.stat.ctime >= todayStart && file.stat.ctime < todayEnd) {
			todayRawCreated++;
		}

		// Count ideas captured today (raw/ with today's date prefix)
		if (file.path.startsWith("raw/") && file.name.startsWith(todayStr)) {
			todayIdeas++;
		}
	}

	// wiki / output / prompts 統計
	const wikiCount = markdownFiles.filter(f => f.path.startsWith("wiki/")).length;
	const outputCount = markdownFiles.filter(f => f.path.startsWith("output/")).length;
	const promptCount = markdownFiles.filter(f => f.path.startsWith("prompts/")).length;

	// Today's created / modified notes
	let todayCreated = 0;
	let todayModified = 0;
	let todayRepairs = 0;
	for (const file of markdownFiles) {
		if (file.stat.ctime >= todayStart && file.stat.ctime < todayEnd) todayCreated++;
		if (file.stat.mtime >= todayStart && file.stat.mtime < todayEnd) todayModified++;
		if (file.stat.mtime >= todayStart && file.stat.mtime < todayEnd) {
			if (file.path.startsWith("wiki/") || file.path.startsWith("raw/")) todayRepairs++;
		}
	}

	// 最近 12 週每日活動
	const recentActivity = computeDailyActivity(app, markdownFiles, 365);

	return {
		noteCount: markdownFiles.length,
		tagCount: tagSet.size,
		tagList: Array.from(tagSet).slice(0, 50),
		linkCount,
		resolvedPercent: 100,
		attachmentCount: attachments.length,
		inboxCount,
		todayCreated,
		todayModified,
		todayIdeas,
		todayRawCreated,
		lastCleanupDate,
		rawPendingCount,
		todayRepairs,
		wikiCount,
		outputCount,
		todayTaskCount: 0,
		promptCount,
		recentActivity,
	};
}

/**
 * 從檔名解析日期（適用 raw/ 的 "X月X日-xxx.md" 命名規則）
 * 回傳 Date 或 null（無法解析）
 */
function parseDateFromFilename(name: string): Date | null {
	// 匹配 "10月10日" 或 "01月01日" 模式
	const match = name.match(/(\d{1,2})月(\d{1,2})日/);
	if (!match) return null;
	const month = parseInt(match[1] || "0", 10);
	const day = parseInt(match[2] || "0", 10);
	if (month < 1 || month > 12 || day < 1 || day > 31) return null;
	// 如果月份 >= 7 用 2025 年，否則用 2026 年（當前為 2026年7月）
	const year = month >= 7 ? 2025 : 2026;
	return new Date(year, month - 1, day);
}

/**
 * 計算最近 N 天每日筆記活動
 * 優先從檔名解析日期，無法解析時才用 stat.mtime
 */
function computeDailyActivity(
	app: App,
	files: TFile[],
	days: number
): DailyActivity[] {
	const result: DailyActivity[] = [];
	const now = new Date();

	// 為每個檔案取得一個最佳日期（檔名優先）
	const fileDates: Date[] = files.map((f) => {
		const fromName = parseDateFromFilename(f.name);
		if (fromName) return fromName;
		// Fallback: 用 mtime
		return new Date(f.stat.mtime);
	});

	for (let i = days - 1; i >= 0; i--) {
		const date = new Date(now);
		date.setDate(date.getDate() - i);
		const dateStr = date.toISOString().slice(0, 10);

		// 計算這一天有多少檔案
		const count = fileDates.filter((d) => {
			return d.getFullYear() === date.getFullYear() &&
				   d.getMonth() === date.getMonth() &&
				   d.getDate() === date.getDate();
		}).length;

		result.push({ date: dateStr, count: Math.min(count, 20) });
	}

	return result;
}
