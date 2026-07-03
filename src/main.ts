import { Plugin } from "obsidian";
import {
	AgentDashboardSettings,
	DEFAULT_SETTINGS,
	DashboardSettingTab,
} from "./settings";
import { DashboardView, DASHBOARD_VIEW_TYPE } from "./dashboard-view";

export default class AgentDashboardPlugin extends Plugin {
	settings!: AgentDashboardSettings;

	async onload() {
		await this.loadSettings();

		// 註冊 Dashboard ItemView
		this.registerView(
			DASHBOARD_VIEW_TYPE,
			(leaf) => new DashboardView(leaf, this.settings)
		);

		// 添加 Ribbon 圖示（一鍵開啟 Dashboard）
		this.addRibbonIcon("bot", "Agent Dashboard", () => {
			this.activateView();
		});

		// 添加命令
		this.addCommand({
			id: "open-agent-dashboard",
			name: "Open Agent Dashboard",
			callback: () => this.activateView(),
		});

		this.addCommand({
			id: "refresh-agent-dashboard",
			name: "Refresh Agent Dashboard",
			callback: async () => {
				const leaves = this.app.workspace.getLeavesOfType("agent-dashboard-view");
				for (const leaf of leaves) {
					const view = leaf.view;
					if (view && typeof (view as any).refresh === "function") {
						await (view as any).refresh();
					}
				}
			},
		});

		// 註冊設定頁籤
		this.addSettingTab(new DashboardSettingTab(this.app, this));
	}

	onunload() {
		// 卸載時清理所有 Dashboard 視圖
		this.app.workspace.detachLeavesOfType(DASHBOARD_VIEW_TYPE);
	}

	async loadSettings() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			(await this.loadData()) as Partial<AgentDashboardSettings>
		);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	/**
	 * 啟動/切換到 Dashboard 視圖
	 */
	async activateView() {
		const { workspace } = this.app;

		// 如果已存在，直接顯示
		const existing = workspace.getLeavesOfType(DASHBOARD_VIEW_TYPE);
		const existingLeaf = existing.length > 0 ? existing[0] : null;
		if (existingLeaf) {
			workspace.revealLeaf(existingLeaf);
			return;
		}

		// 否則在右側面板新建
		const leaf = workspace.getRightLeaf(false);
		if (leaf === null) return;
		await leaf.setViewState({
			type: DASHBOARD_VIEW_TYPE,
			active: true,
		});
		workspace.revealLeaf(leaf);
	}
}
