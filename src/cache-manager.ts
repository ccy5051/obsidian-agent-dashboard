import { App, TFile, TFolder } from "obsidian";

/**
 * 快取管理器
 * 將外部 API 資料寫入 Vault 中的 JSON 檔案，
 * 實現 UI 層與資料抓取層分離。
 */
export class CacheManager {
	private app: App;
	private basePath: string;

	constructor(app: App, basePath: string) {
		this.app = app;
		this.basePath = basePath.replace(/\/+$/, "");
	}

	/**
	 * 確保快取目錄存在
	 */
	private async ensureCacheDir(): Promise<void> {
		const dir = this.app.vault.getAbstractFileByPath(this.basePath);
		if (!dir || !(dir instanceof TFolder)) {
			await this.app.vault.createFolder(this.basePath);
		}
	}

	/**
	 * 寫入快取（JSON）
	 */
	async set<T>(key: string, data: T): Promise<void> {
		await this.ensureCacheDir();
		const path = `${this.basePath}/${key}.json`;
		const content = JSON.stringify(data, null, 2);

		const existing = this.app.vault.getAbstractFileByPath(path);
		if (existing instanceof TFile) {
			await this.app.vault.modify(existing, content);
		} else {
			await this.app.vault.create(path, content);
		}
	}

	/**
	 * 讀取快取（JSON），不存在則回傳 null
	 */
	async get<T>(key: string): Promise<T | null> {
		const path = `${this.basePath}/${key}.json`;
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!file || !(file instanceof TFile)) {
			return null;
		}
		try {
			const content = await this.app.vault.read(file);
			return JSON.parse(content) as T;
		} catch {
			return null;
		}
	}

	/**
	 * 快取是否仍在有效期內
	 */
	isFresh(cachedAt: number, ttlMs: number): boolean {
		return Date.now() - cachedAt < ttlMs;
	}
}
