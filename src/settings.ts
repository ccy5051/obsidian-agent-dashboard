import { App, Plugin, PluginSettingTab, Setting } from "obsidian";

/**
 * Dashboard 插件設定
 */
export interface AgentDashboardSettings {
	/** GitHub API Token（可選） */
	githubToken: string;
	/** RSS Feed URL 列表（逗號分隔） */
	rssFeeds: string;
	/** 自動刷新間隔（分鐘），0 = 不自動刷新 */
	autoRefreshMinutes: number;
	/** Dashboard 快取路徑（相對於 Vault 根目錄） */
	cachePath: string;
	/** Vault 報告產出路徑 */
	reportsPath: string;
}

export const DEFAULT_SETTINGS: AgentDashboardSettings = {
	githubToken: "",
	rssFeeds: "",
	autoRefreshMinutes: 15,
	cachePath: "dashboard/cache",
	reportsPath: "output",
};

/**
 * Dashboard 設定頁籤
 */
export class DashboardSettingTab extends PluginSettingTab {
	plugin: Plugin & { settings: AgentDashboardSettings };

	constructor(app: App, plugin: Plugin & { settings: AgentDashboardSettings }) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl("h2", { text: "Agent Dashboard 設定" });

		new Setting(containerEl)
			.setName("GitHub Token")
			.setDesc("用於 GitHub API 認證（可選，不用則使用公開 API）")
			.addText((text) =>
				text
					.setPlaceholder("ghp_...")
					.setValue(this.plugin.settings.githubToken)
					.onChange(async (value) => {
						this.plugin.settings.githubToken = value;
						await this.plugin.saveData(this.plugin.settings);
					})
			);

		new Setting(containerEl)
			.setName("RSS Feeds")
			.setDesc("RSS Feed URL，多個請用逗號分隔")
			.addText((text) =>
				text
					.setPlaceholder("https://example.com/feed.xml, ...")
					.setValue(this.plugin.settings.rssFeeds)
					.onChange(async (value) => {
						this.plugin.settings.rssFeeds = value;
						await this.plugin.saveData(this.plugin.settings);
					})
			);

		new Setting(containerEl)
			.setName("自動刷新間隔")
			.setDesc("Dashboard 自動重新整理的間隔（分鐘），設為 0 關閉自動刷新")
			.addSlider((slider) =>
				slider
					.setLimits(0, 60, 5)
					.setValue(this.plugin.settings.autoRefreshMinutes)
					.setDynamicTooltip()
					.onChange(async (value) => {
						this.plugin.settings.autoRefreshMinutes = value;
						await this.plugin.saveData(this.plugin.settings);
					})
			);

		new Setting(containerEl)
			.setName("快取路徑")
			.setDesc("外部資料快取的 Vault 相對路徑")
			.addText((text) =>
				text
					.setPlaceholder("dashboard/cache")
					.setValue(this.plugin.settings.cachePath)
					.onChange(async (value) => {
						this.plugin.settings.cachePath = value;
						await this.plugin.saveData(this.plugin.settings);
					})
			);

		new Setting(containerEl)
			.setName("報告路徑")
			.setDesc("Agent 報告的產出路徑")
			.addText((text) =>
				text
					.setPlaceholder("Reports")
					.setValue(this.plugin.settings.reportsPath)
					.onChange(async (value) => {
						this.plugin.settings.reportsPath = value;
						await this.plugin.saveData(this.plugin.settings);
					})
			);
	}
}
