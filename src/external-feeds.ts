import { App, requestUrl } from "obsidian";
import { CacheManager } from "./cache-manager";

/** 外部 Feed 單一項目 */
export interface FeedItem {
	title: string;
	source: string;
	url: string;
	time: string;      // 顯示用（"2h ago"）
	timestamp: number;  // 排序用
}

/** Feed 資料 + 快取時間戳 */
export interface FeedData {
	items: FeedItem[];
	cachedAt: number;
}

/** Hacker News 文章 */
interface HNItem {
	id: number;
	title?: string;
	url?: string;
	time?: number;
	by?: string;
	score?: number;
}

/**
 * 外部資訊流整合
 */
export class ExternalFeeds {
	private cache: CacheManager;
	private static TTL = 10 * 60 * 1000; // 10 分鐘

	constructor(app: App, cachePath: string) {
		this.cache = new CacheManager(app, cachePath);
	}

	/** 抓取所有 Feed */
	async fetchAll(): Promise<{ github: FeedItem[]; rss: FeedItem[]; hn: FeedItem[] }> {
		const [github, rss, hn] = await Promise.all([
			this.fetchGitHub(),
			this.fetchHackerNews(),
			this.fetchRSS([]),
		]);
		return { github, rss, hn };
	}

	// ===== GitHub =====
	async fetchGitHub(): Promise<FeedItem[]> {
		const cached = await this.cache.get<FeedData>("github-feed");
		if (cached && this.cache.isFresh(cached.cachedAt, ExternalFeeds.TTL)) {
			return cached.items;
		}

		try {
			const resp = await requestUrl({
				url: "https://api.github.com/search/repositories?q=AI+agent+topic:obsidian&sort=updated&per_page=5",
				headers: {
					"Accept": "application/vnd.github.v3+json",
					"User-Agent": "Obsidian-AgentDashboard",
				},
			});
			const data = resp.json;
			const items: FeedItem[] = (data.items || []).slice(0, 5).map(
				(repo: Record<string, unknown>) => ({
					title: `${repo.full_name as string} — ${(repo.description as string) || ""}`,
					source: "github.com",
					url: repo.html_url as string,
					time: this.relativeTime(Date.parse(repo.pushed_at as string)),
					timestamp: Date.parse(repo.pushed_at as string),
				})
			);

			await this.cache.set("github-feed", { items, cachedAt: Date.now() });
			return items;
		} catch {
			return cached?.items || [];
		}
	}

	// ===== Hacker News =====
	async fetchHackerNews(): Promise<FeedItem[]> {
		const cached = await this.cache.get<FeedData>("hn-feed");
		if (cached && this.cache.isFresh(cached.cachedAt, ExternalFeeds.TTL)) {
			return cached.items;
		}

		try {
			// 取前 20 條 top stories
			const idsResp = await requestUrl({
				url: "https://hacker-news.firebaseio.com/v0/topstories.json",
			});
			const ids: number[] = (idsResp.json as number[]).slice(0, 20);

			// 一次取 5 條（避免過多請求）
			const topIds = ids.slice(0, 5);
			const stories = await Promise.all(
				topIds.map((id) =>
					requestUrl({
						url: `https://hacker-news.firebaseio.com/v0/item/${id}.json`,
					}).then((r) => r.json as HNItem)
				)
			);

			// 過濾掉沒有 title 的
			const items: FeedItem[] = stories
				.filter((s): s is HNItem & { title: string } => !!s && !!s.title)
				.map((s) => ({
					title: s.title,
					source: "news.ycombinator.com",
					url: s.url || `https://news.ycombinator.com/item?id=${s.id}`,
					time: this.relativeTime((s.time || 0) * 1000),
					timestamp: (s.time || 0) * 1000,
				}));

			await this.cache.set("hn-feed", { items, cachedAt: Date.now() });
			return items;
		} catch {
			return cached?.items || [];
		}
	}

	// ===== RSS =====
	async fetchRSS(feedUrls: string[]): Promise<FeedItem[]> {
		if (feedUrls.length === 0) {
			// 預設 RSS
			feedUrls = ["https://hnrss.org/frontpage?count=5"];
		}

		const cached = await this.cache.get<FeedData>("rss-feed");
		if (cached && this.cache.isFresh(cached.cachedAt, ExternalFeeds.TTL)) {
			return cached.items;
		}

		try {
			const items: FeedItem[] = [];
			for (const url of feedUrls) {
				try {
					const resp = await requestUrl({ url });
					const text = resp.text;
					const parsed = this.parseRSS(text, url);
					items.push(...parsed);
				} catch {
					// 單個 Feed 失敗不影響整體
				}
			}

			// 按時間排序
			items.sort((a, b) => b.timestamp - a.timestamp);
			const top = items.slice(0, 5);

			await this.cache.set("rss-feed", { items: top, cachedAt: Date.now() });
			return top;
		} catch {
			return cached?.items || [];
		}
	}

	/** 簡易 RSS XML 解析器 */
	private parseRSS(xml: string, feedUrl: string): FeedItem[] {
		const items: FeedItem[] = [];

		// 用 regex 解析 item 區塊（輕量，不依賴 XML 解析器）
		const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
		const titleRegex = /<title><!\[CDATA\[(.*?)\]\]><\/title>|<title>(.*?)<\/title>/i;
		const linkRegex = /<link>(.*?)<\/link>/i;
		const pubDateRegex = /<pubDate>(.*?)<\/pubDate>|<dc:date>(.*?)<\/dc:date>/i;

		let match: RegExpExecArray | null;
		while ((match = itemRegex.exec(xml)) !== null) {
			const block = match[1] || "";
			const titleMatch = titleRegex.exec(block);
			const linkMatch = linkRegex.exec(block);
			const dateMatch = pubDateRegex.exec(block);

			const title = titleMatch
				? (titleMatch[1] || titleMatch[2] || "")
				: "";
			const link = linkMatch ? (linkMatch[1] || "") : "";
			const dateStr = dateMatch ? (dateMatch[1] || dateMatch[2] || "") : "";

			if (!title) continue;

			const timestamp = dateStr ? Date.parse(dateStr) : Date.now();
			items.push({
				title,
				source: (() => { try { return new URL(feedUrl).hostname; } catch { return "rss"; } })(),
				url: link,
				time: Number.isNaN(timestamp) ? "recent" : this.relativeTime(timestamp),
				timestamp: Number.isNaN(timestamp) ? Date.now() : timestamp,
			});
		}

		return items;
	}

	/** 計算相對時間 */
	private relativeTime(timestamp: number): string {
		const diff = Date.now() - timestamp;
		const minutes = Math.floor(diff / 60000);
		const hours = Math.floor(diff / 3600000);
		const days = Math.floor(diff / 86400000);

		if (minutes < 1) return "just now";
		if (minutes < 60) return `${minutes}m ago`;
		if (hours < 24) return `${hours}h ago`;
		if (days < 7) return `${days}d ago`;
		return `${Math.floor(days / 7)}w ago`;
	}
}
