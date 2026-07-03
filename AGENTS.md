# Agent Dashboard — Obsidian 插件開發規則

## 專案身份
- 這是一個 **TypeScript** 編寫的 **Obsidian community plugin** 項目，**不是** Obsidian Vault。
- 插件 ID：`agent-dashboard`
- 顯示名稱：`Johnny's Agent Dashboard`
- 版本：`0.1.0`
- 作者：`Johnny`

## 常用命令
```bash
npm install        # 安裝依賴
npm run dev        # 開發模式（watch）
npm run build      # 建置（tsc + esbuild）
npm run lint       # ESLint 檢查
```

## 產出物
Obsidian 插件目錄中最終只需要三個檔案：
- `main.js`
- `manifest.json`
- `styles.css`

## 開發原則
1. 優先使用 Obsidian 官方公開 API，不依賴未公開內部 API。
2. 第一版實現保持最小、可測試、可迭代。
3. 不要隨意新增生產依賴。
4. 涉及網路請求、遙測、雲同步、刪除檔案、修改真實 Vault 之前，**必須先說明並等待確認**。
5. Dashboard UI 相關任務優先參考 `.skills/frontend-design/SKILL.md`。
6. Obsidian API、生命週期、manifest、安全、無障礙、插件審核規則優先參考 `.skills/obsidian-plugin-skill/SKILL.md`。
7. 不要提交 API key、token、本地 Vault 路徑或私人數據。
8. 不要創建 Git remote，不要發佈倉庫，除非我明確要求。
9. 大範圍修改前，先說明目標、涉及檔案、最小實現方案。
10. 修改程式碼後，運行 build；如有 lint，也運行 lint。

## 重要注意事項
- 本專案的 Obsidian Vault 位置：`/Users/johnny/Documents/Obsidian Vault/`
- 開發時不修改 Vault 內的實際 `.obsidian/plugins/`，除非要測試載入
- 專案目錄：`/Users/johnny/Desktop/Codex/Workspace/projects/project31-AI智能体Dashboard/`
