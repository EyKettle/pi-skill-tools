/** Non-Markdown text ignores section controls and is shown in full. */
import path from "node:path";
import { Type } from "typebox";
import type { SectionSelector } from "../failure/types";
import { projectSections, selectSections, SUBSECTION_VISIBILITIES } from "../files/section";
import type { SectionProjection, SubsectionVisibility } from "../files/section";
import { readSkillFile, resolveSkillFile } from "../files/read";
import { previewSkillText } from "../model-channel/output";
import type { PreviewContent } from "../model-channel/output";
import { buildPreviewSkillPayload } from "../tui-channel/payload";
import { invalidId, resolveTarget } from "./common";
import { failureOutcome, successOutcome } from "./types";
import type { ToolDeps, ToolOutcome } from "./types";

const TOOL = "preview_skill";

export function definePreviewSkillTool(deps: ToolDeps) {
	return {
		name: TOOL,
		label: "Preview skill",
		description:
			"Show a skill file's size, line count, and timestamps, and read its full text or selected Markdown sections. " +
			"`id` is the skill's ID, or its ID with a related-file suffix. " +
			"`section` and `subsectionVisibility` apply only to Markdown (.md) files; for other text files, both are ignored and the complete text is shown. " +
			"`section` is a heading title without the leading `#`, the hierarchical ordinal a heading carries, or a list of them; " +
			"omit it on a Markdown file to list the section tree. " +
			"Every selector stands on its own: the sections that resolve are shown, and the ones that do not are reported beside them. " +
			"The file is read whole; its content is returned in the tool result, and the call neither loads nor mounts the skill. " +
			"Result: one line naming the resolved skill and the file's absolute path, then the statistics, " +
			"then the full text, selected sections, or the section tree between separators, " +
			"and a warning list for the selections that reached no heading.",
		parameters: Type.Object({
			id: Type.String({
				description: "The skill's ID, or its ID with a related-file suffix.",
			}),
			section: Type.Optional(
				Type.Union(
					[
						Type.String({
							description: "A heading title, without the leading `#`.",
						}),
						Type.String({
							description: "The hierarchical ordinal a heading carries: 0, 1, 2.1, …",
						}),
						Type.Array(Type.Union([Type.String(), Type.String()]), {
							description: "One or more sections: heading titles and hierarchical ordinals.",
						}),
					],
					{
						description:
							"The section to read: a heading title, the hierarchical ordinal a heading carries, or a list of them. " +
							"Omit it on a Markdown file to list the section tree; ignored for other text files, which are shown in full.",
					},
				),
			),
			subsectionVisibility: Type.Optional(
				Type.Union(
					SUBSECTION_VISIBILITIES.choices.map((visibility) => Type.Literal(visibility)),
					{
						default: SUBSECTION_VISIBILITIES.default,
						description:
							"Control the subsections of selected Markdown sections: hide omits them; " +
							"tree lists all descendant headings; expand shows every descendant heading and body without ordinals. " +
							"Ignored for other text files or when section is omitted or an empty list.",
					},
				),
			),
		}),
		execute(args: Record<string, unknown>): ToolOutcome {
			if (typeof args.id !== "string") {
				return failureOutcome(TOOL, invalidId(args.id));
			}
			// The argument is read before the file is: an argument the schema
			// forbids must not spend a read to find out.
			const selectors = sectionSelectors(args.section);
			const subsectionVisibility = subsectionVisibilityOf(args.subsectionVisibility);
			const index = deps.index();
			const target = resolveTarget(index, args.id);
			if (!target.ok) {
				return failureOutcome(TOOL, target.failure);
			}
			const resolved = resolveSkillFile(target.entry.baseDir, target.refPath);
			if (!resolved.ok) {
				return failureOutcome(TOOL, resolved.failure);
			}
			const read = readSkillFile(resolved.path);
			if (!read.ok) {
				return failureOutcome(TOOL, read.failure);
			}
			const markdown = isMarkdownFile(resolved.path);
			const selection =
				markdown && selectors !== undefined
					? selectSections(read.sections, selectors)
					: undefined;
			const projection = markdown
				? projectSections(read.sections, selection, subsectionVisibility)
				: undefined;
			return successOutcome(
				previewSkillText({
					source: { displayId: target.displayId, path: resolved.path },
					totalLines: read.lines,
					totalBytes: read.bytes,
					createdAt: read.createdAt.toISOString(),
					updatedAt: read.updatedAt.toISOString(),
					content:
						projection === undefined
							? { mode: "raw", text: read.text }
							: previewContent(projection),
					issues:
						selection === undefined
							? []
							: selection.issues.map((issue) => issue.failure),
				}),
				buildPreviewSkillPayload({
					totalLines: read.lines,
					viewedLines: projection?.viewedLines ?? read.lines,
					issues: selection === undefined ? [] : selection.issues,
				}),
			);
		},
	};
}

function subsectionVisibilityOf(value: unknown): SubsectionVisibility {
	if (value === undefined) {
		return SUBSECTION_VISIBILITIES.default;
	}
	const visibility = SUBSECTION_VISIBILITIES.choices.find((choice) => choice === value);
	if (visibility !== undefined) {
		return visibility;
	}
	throw new Error(
		`preview_skill requires \`subsectionVisibility\` to be one of: ${SUBSECTION_VISIBILITIES.choices.join(", ")}`,
	);
}

/** Reject malformed selectors instead of treating them as an omitted section. */
function sectionSelectors(value: unknown): readonly SectionSelector[] | undefined {
	if (value === undefined) {
		return undefined;
	}
	if (Array.isArray(value)) {
		const selectors = value.map((item) => selectorOf(item));
		return selectors.length === 0 ? undefined : selectors;
	}
	return [selectorOf(value)];
}

function selectorOf(value: unknown): SectionSelector {
	if (typeof value === "string") {
		return isOrdinal(value) ? { kind: "line", line: value } : { kind: "name", name: value };
	}
	if (typeof value === "number" && Number.isFinite(value)) {
		return { kind: "line", line: String(value) };
	}
	throw new Error(
		"preview_skill requires `section` to name a heading title or a heading ordinal",
	);
}

function isOrdinal(value: string): boolean {
	return /^\d+(?:\.\d+)*$/.test(value);
}

function isMarkdownFile(filePath: string): boolean {
	return path.extname(filePath).toLowerCase() === ".md";
}

function previewContent(projection: SectionProjection): PreviewContent {
	if (projection.mode === "tree") {
		return { mode: "tree", tree: projection.headings };
	}
	return {
		mode: "sections",
		sections: projection.sections.map((section) => ({
			heading: section.heading,
			content: section.content,
			subSections: section.subSections,
		})),
	};
}
