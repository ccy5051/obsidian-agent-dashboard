import { App, TFile } from "obsidian";

/** Vault 健康度資料 */
export interface VaultHealth {
	healthScore: number;
	linkIntegrity: number;
	brokenLinks: number;
	orphanNotes: number;
	metadataCoverage: number;
	missingFields: number;
	totalFields: number;
	inboxFiles: { name: string; path: string; mtime: number }[];
	missingFrontmatter: { path: string; missing: string[] }[];
	orphanList: { path: string; incoming: number; outgoing: number }[];
	brokenLinkList: { path: string; target: string }[];
}

const REQUIRED_FIELDS = ["title", "type", "status", "tags", "created", "updated"];

/**
 * 掃描 Vault 健康度
 */
export async function scanVaultHealth(app: App): Promise<VaultHealth> {
	const files = app.vault.getFiles();
	const mdFiles = files.filter((f) => f.extension === "md");

	let brokenLinks = 0;
	let orphanNotes = 0;
	let metadataCoverage = 0;
	let missingFields = 0;
	let totalFields = 0;

	const inboxFiles: { name: string; path: string; mtime: number }[] = [];
	const missingFrontmatter: { path: string; missing: string[] }[] = [];
	const orphanList: { path: string; incoming: number; outgoing: number }[] = [];
	const brokenLinkList: { path: string; target: string }[] = [];

	// Track all note paths for orphan detection
	const allPaths = new Set(mdFiles.map((f) => f.path));
	// Track backlinks (resolved paths)
	const backlinkCount = new Map<string, number>();

	for (const file of mdFiles) {
		const cache = app.metadataCache.getFileCache(file);
		if (!cache) continue;

		// Check frontmatter
		const fm = cache.frontmatter;
		const missing: string[] = [];
		if (fm) {
			for (const field of REQUIRED_FIELDS) {
				if (!(field in fm)) {
					missing.push(field);
				}
			}
		} else {
			// No frontmatter at all
			missing.push(...REQUIRED_FIELDS);
		}
		if (missing.length > 0) {
			missingFrontmatter.push({ path: file.path, missing });
			missingFields += missing.length;
		}
		totalFields += REQUIRED_FIELDS.length;

		// Count outgoing links (resolved)
		if (cache.links) {
			for (const link of cache.links) {
				const targetPath = link.link + ".md";
				if (allPaths.has(targetPath)) {
					backlinkCount.set(targetPath, (backlinkCount.get(targetPath) || 0) + 1);
				}
			}
		}

		// Count BROKEN links (unresolvedLinks from MetadataCache)
		// unresolvedLinks is Record<sourcePath, Record<linkTarget, count>>
		const fileUnresolved = app.metadataCache.unresolvedLinks?.[file.path];
		if (fileUnresolved) {
			for (const [target, cnt] of Object.entries(fileUnresolved)) {
				if (cnt > 0) {
					brokenLinks += cnt;
					if (brokenLinkList.length < 100) {
						brokenLinkList.push({ path: file.path, target });
					}
				}
			}
		}
	}

	// Detect orphans: files with no incoming links
	const ALL_REQUIRED = REQUIRED_FIELDS.length;
	metadataCoverage = totalFields > 0
		? Math.round(((totalFields - missingFields) / totalFields) * 100)
		: 100;

	// Orphan notes (no backlinks, not in system folders)
	for (const file of mdFiles) {
		if (file.path.startsWith("prompts/") || file.path.startsWith(".obsidian/")) continue;
		const incoming = backlinkCount.get(file.path) || 0;
		const cache = app.metadataCache.getFileCache(file);
		const outgoing = cache?.links?.length || 0;

		if (incoming === 0 && file.path.startsWith("raw/")) {
			inboxFiles.push({
				name: file.name,
				path: file.path,
				mtime: file.stat.mtime,
			});
		}

		if (incoming === 0 && outgoing === 0) {
			orphanNotes++;
			if (orphanList.length < 100) {
				orphanList.push({ path: file.path, incoming, outgoing });
			}
		}
	}

	// Health score: weighted composite
	const fmScore = metadataCoverage;                // 0-100
	const linkScore = Math.max(0, 100 - Math.round((brokenLinks / Math.max(mdFiles.length, 1)) * 100)); // link health
	const orphanScore = Math.max(0, 100 - Math.round((orphanNotes / Math.max(mdFiles.length, 1)) * 30)); // orphan penalty less severe
	const healthScore = Math.round(fmScore * 0.4 + linkScore * 0.35 + orphanScore * 0.25);
	const linkIntegrity = Math.max(0, 100 - Math.round((brokenLinks / Math.max(mdFiles.length, 1)) * 100));

	// Deduplicate inbox files (limit to most recent 10)
	inboxFiles.sort((a, b) => b.mtime - a.mtime);

	return {
		healthScore,
		linkIntegrity,
		brokenLinks,
		orphanNotes,
		metadataCoverage,
		missingFields,
		totalFields,
		inboxFiles: inboxFiles.slice(0, 10),
		missingFrontmatter: missingFrontmatter.slice(0, 10),
		orphanList: orphanList.slice(0, 10),
		brokenLinkList: brokenLinkList.slice(0, 10),
	};
}
