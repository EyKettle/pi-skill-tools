/** The model channel's visible text, which the TUI displays verbatim. */
import type { Failure } from "../failure/types";
import { sectionIssueText } from "./failure-text";

export interface ListedItem {
	readonly displayId: string;
	readonly path: string;
}

export interface SearchHit {
	readonly displayId: string;
	readonly frontmatter: string;
}

export interface ChangeRow {
	readonly displayId: string;
	readonly action: "Loaded" | "Refreshed" | "Unchanged" | "Unloaded";
}

export interface PreviewEntry {
	readonly ordinal: string;
	readonly heading: string;
}

export interface PreviewSection {
	readonly heading: string;
	readonly content: string;
	/** The nested headings, in source order: the section's own directory. */
	readonly subSections: readonly PreviewEntry[];
}

export type PreviewContent =
	| { readonly mode: "tree"; readonly tree: readonly PreviewEntry[] }
	| { readonly mode: "sections"; readonly sections: readonly PreviewSection[] }
	| { readonly mode: "raw"; readonly text: string };

export interface PreviewText {
	readonly source: ListedItem;
	readonly totalLines: number;
	readonly totalBytes: number;
	readonly createdAt: string;
	readonly updatedAt: string;
	readonly content: PreviewContent;
	/** The selections that reached no heading. */
	readonly issues: readonly Failure[];
}

export interface RemovedSkill {
	readonly path: string;
	readonly files: readonly string[];
}

export interface MovedSkill {
	readonly from: string;
	readonly to: string;
	readonly files: readonly {
		readonly from: string;
		readonly to: string;
	}[];
}

export const EMPTY_LIST_SKILLS = "No skill found";
export const EMPTY_LIST_TAGS = "No tag found";
export const EMPTY_LIST_FILES = "No file found";
export const SINGLE_FILE_SKILL = "Single file skill has no related files";
export const EMPTY_PREVIEW = "Nothing to view";
export const EMPTY_SEARCH = "No matches";
export const EMPTY_CREATE = "Nothing to write";

export function listSkillsText(items: readonly ListedItem[]): string {
	return listText(items, EMPTY_LIST_SKILLS);
}

export function listSkillTagsText(tags: readonly string[]): string {
	if (tags.length === 0) {
		return EMPTY_LIST_TAGS;
	}
	return tags.join(", ");
}

export function listSkillFilesText(items: readonly ListedItem[]): string {
	return listText(items, EMPTY_LIST_FILES);
}

/** Raw text keeps its original line endings and trailing spaces. */
export function previewSkillText(preview: PreviewText): string {
	const source = itemLine(preview.source);
	if (preview.totalLines === 0) {
		return `${source}\n${EMPTY_PREVIEW}`;
	}
	const lines = [
		source,
		`Total Lines: ${preview.totalLines}`,
		`Total Bytes: ${preview.totalBytes}`,
		`Created At: ${preview.createdAt}`,
		`Updated At: ${preview.updatedAt}`,
		"======",
	];
	if (preview.content.mode === "raw") {
		lines.push(preview.content.text, "======");
	} else {
		lines.push(...contentLines(preview.content), "======");
	}
	lines.push(...sectionIssueLines(preview.issues));
	return lines.join("\n");
}

function sectionIssueLines(issues: readonly Failure[]): string[] {
	if (issues.length === 0) {
		return [];
	}
	return [
		"[WARN] Some section selections failed:",
		...issues.map(sectionIssueText),
	];
}

function contentLines(
	content: Exclude<PreviewContent, { readonly mode: "raw" }>,
): string[] {
	if (content.mode === "tree") {
		return content.tree.map(treeLine);
	}
	const lines: string[] = [];
	for (const [index, section] of content.sections.entries()) {
		if (index > 0) {
			lines.push("");
		}
		lines.push(...sectionLines(section));
	}
	return lines;
}

function sectionLines(section: PreviewSection): string[] {
	const parts = [section.heading];
	if (section.content !== "") {
		parts.push(section.content);
	}
	if (section.subSections.length > 0) {
		parts.push(
			section.subSections.map(treeLine).join("\n"),
		);
	}
	return parts.join("\n\n").split("\n");
}

function treeLine(entry: PreviewEntry): string {
	return `${entry.ordinal}:${entry.heading}`;
}

export function searchSkillText(hits: readonly SearchHit[]): string {
	if (hits.length === 0) {
		return EMPTY_SEARCH;
	}
	return hits
		.map((hit) => `[${hit.displayId}]\n${hit.frontmatter}`)
		.join("\n\n");
}

/** The same result applies to both operations; the action word distinguishes them. */
export function changeSkillText(rows: readonly ChangeRow[]): string {
	return changeText(rows);
}

export function createSkillText(path: string): string {
	return `Actual Wrote Path: ${path}`;
}

export function removeSkillText(removed: RemovedSkill): string {
	return [
		`Removed folder: ${removed.path}`,
		"Removed files:",
		...removed.files.map((file) => `- ${file}`),
	].join("\n");
}

export function renameSkillText(moved: MovedSkill): string {
	return [
		`Moved path: ${moved.from} → ${moved.to}`,
		"Moved files:",
		...moved.files.map((file) => `- ${file.from} → ${file.to}`),
	].join("\n");
}

export function removedFileText(path: string): string {
	return `Removed: ${path}`;
}

export function movedFileText(path: string): string {
	return `Moved: ${path}`;
}

function listText(items: readonly ListedItem[], empty: string): string {
	if (items.length === 0) {
		return empty;
	}
	return items.map(itemLine).join("\n");
}

function itemLine(item: ListedItem): string {
	return `[${item.displayId}] ${item.path}`;
}

function changeText(rows: readonly ChangeRow[]): string {
	const groups = new Map<string, string[]>();
	for (const row of rows) {
		const ids = groups.get(row.action);
		if (ids === undefined) {
			groups.set(row.action, [`[${row.displayId}]`]);
		} else {
			ids.push(`[${row.displayId}]`);
		}
	}
	return Array.from(groups, ([action, ids]) => `${action} ${ids.join("")}`).join(
		"\n",
	);
}
