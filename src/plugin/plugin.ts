/**
 * The plugin: the one module that knows the host.
 *
 * Everything it takes from `@earendil-works/pi-coding-agent` arrives through a
 * dynamic import inside this file, so the rest of the tree compiles and tests
 * without the host. What it builds is wiring: configuration, the index
 * snapshot, the loaded set and its ports, the tool layer's deps, the ten
 * tools with their cards, the four commands, the status bar, and the mount
 * segment.
 */
import { homedir } from "node:os";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { buildIndex, resolveLocations } from "../discovery/registry";
import type { Index, RegistryEntry } from "../discovery/types";
import { countLines, readSkillFile, resolveSkillFile } from "../files/read";
import { walkFiles } from "../files/list";
import type { ManagementPorts } from "../management/types";
import { GUIDANCE_TEXT, PREVIEW_GUIDANCE_TEXT } from "../model-channel/guidance";
import { createSkillTree } from "../skill-tree/assembly";
import type {
	CommitEntry,
	PathCommit,
	SkillTree,
	SkillTreeReport,
} from "../skill-tree/types";
import { emptyCard, renderCard, renderTitle } from "../tui-channel/cards";
import { isTransportPayload } from "../tui-channel/payload";
import { presentRow } from "../tui-channel/presentation";
import type { CardMeasure } from "../tui-channel/presentation";
import { renderStatus } from "../tui-channel/status";
import type { TransportPayload } from "../tui-channel/types";
import { buildSkillToolsSegment } from "../deps/tail-prompt";
import { defineCancelSkillTool } from "../tools/cancel-skill";
import { defineCreateSkillTool } from "../tools/create-skill";
import { defineImportSkillTool } from "../tools/import-skill";
import { defineListSkillFilesTool } from "../tools/list-skill-files";
import { defineListSkillsTool } from "../tools/list-skills";
import { defineListSkillTagsTool } from "../tools/list-skill-tags";
import { definePreviewSkillTool } from "../tools/preview-skill";
import { defineRemoveSkillTool } from "../tools/remove-skill";
import { defineRenameSkillTool } from "../tools/rename-skill";
import { defineSearchSkillTool } from "../tools/search-skill";
import type { SkillTreeToolDeps, ToolDeps } from "../tools/types";
import { runCommand } from "./commands";
import type { CommandName } from "./commands";
import { appendGuidance, installContextHooks } from "./hooks";
import type { ContextHandlers, EventSource } from "./hooks";
import { resolveConfig } from "./settings";
import type { ResolvedConfig } from "./settings";

/** The `customType` the commit entries ride. */
export const COMMIT_ENTRY_TYPE = "skill-tools-commit";

/** The key the status bar segment registers under. */
export const STATUS_KEY = "skill-tools";

/** The tail prompt's two events, as that extension publishes them. */
const TAIL_PROMPT_REGISTER_EVENT = "tail-prompt:register";
const TAIL_PROMPT_READY_EVENT = "tail-prompt:ready";

/** The tools whose call changes what is on disk. */
const WRITES: ReadonlySet<string> = new Set([
	"create_skill",
	"rename_skill",
	"remove_skill",
]);

/** The tools whose card is its labels, without the default shell. */
const LABEL_ONLY: ReadonlySet<string> = new Set(["import_skill", "cancel_skill"]);

/** The host surface this plugin uses; the module satisfies it structurally. */
export interface PluginHost {
	getAgentDir(): string;
	readonly CONFIG_DIR_NAME: string;
}

/** The stored copy's surface, as `pi-session-state` states it. */
export interface CopyStore {
	read(ctx: ExtensionContext): unknown;
	write(ctx: ExtensionContext, value: unknown): void;
}

/** Test seams: production supplies neither, and both defaults are lazy. */
export interface PluginSeams {
	readonly host?: PluginHost;
	readonly homeDir?: string;
	readonly sessionState?: CopyStore;
}

export async function createPlugin(
	pi: ExtensionAPI,
	seams: PluginSeams = {},
): Promise<void> {
	let initialization: Promise<ContextHandlers<ExtensionContext>> | undefined;
	// SAFETY: pi's event-specific overloads share this context callback shape.
	const events = pi as unknown as EventSource<ExtensionContext>;
	installContextHooks<ExtensionContext>(events, {
		async start(ctx) {
			const handlers = await (initialization ??= initializePlugin(pi, seams, ctx));
			await handlers.start(ctx);
		},
		async navigate(ctx) {
			const handlers = await initialization;
			await handlers?.navigate(ctx);
		},
		async shutdown(ctx) {
			const handlers = await initialization;
			await handlers?.shutdown(ctx);
		},
	});
}

async function initializePlugin(
	pi: ExtensionAPI,
	seams: PluginSeams,
	ctx: ExtensionContext,
): Promise<ContextHandlers<ExtensionContext>> {
	const host: PluginHost =
		seams.host ?? (await import("@earendil-works/pi-coding-agent"));
	const agentDir = host.getAgentDir();
	const configDirName = host.CONFIG_DIR_NAME;

	// --- configuration and the index snapshot --------------------------------

	let cwd = ctx.cwd;
	let config: ResolvedConfig = resolveConfig({ agentDir, cwd, configDirName });
	const skillTreeEnabled = config.skillTreeEnabled;
	const guidance = skillTreeEnabled ? GUIDANCE_TEXT : PREVIEW_GUIDANCE_TEXT;
	let index: Index = buildSnapshot(config, agentDir, cwd, seams.homeDir ?? homedir());

	function refreshIndex(at?: string): Index {
		if (at !== undefined) cwd = at;
		config = resolveConfig({ agentDir, cwd, configDirName });
		index = buildSnapshot(config, agentDir, cwd, seams.homeDir ?? homedir());
		return index;
	}

	// --- the loaded set ------------------------------------------------------

	/** The context the ports act on, carried across events. */
	let current: ExtensionContext | undefined = ctx;

	async function assembleTree(): Promise<SkillTree> {
		const sessionState: CopyStore =
			seams.sessionState ??
			(await import("pi-session-state")).openSessionState<unknown>({
				pluginId: "skill-tools",
				scope: "session",
			});
		const pathCommits = (): readonly PathCommit[] => {
			if (current === undefined) return [];
			const commits: PathCommit[] = [];
			for (const entry of current.sessionManager.getBranch()) {
				if (entry.type !== "custom" || entry.customType !== COMMIT_ENTRY_TYPE) {
					continue;
				}
				commits.push({ id: entry.id, entry: entry.data as CommitEntry });
			}
			return commits;
		};

		return createSkillTree({
			readCopy: () =>
				current === undefined ? undefined : sessionState.read(current),
			writeCopy: (copy) => {
				if (current !== undefined) sessionState.write(current, copy);
			},
			readPath: pathCommits,
			leafId: () => current?.sessionManager.getLeafId() ?? "",
			appendEntry: (entry) => pi.appendEntry(COMMIT_ENTRY_TYPE, entry),
			registerSegment: (text) =>
				pi.events.emit(
					TAIL_PROMPT_REGISTER_EVENT,
					buildSkillToolsSegment(text),
				),
			report: (reason) => {
				if (ctxHasUi(current)) current.ui.notify(reportText(reason), "warning");
			},
			historyEnabled: () => config.historyEnabled,
			readBody: (entry, refPath) => bodyOf(entry, refPath),
		});
	}

	const tree = skillTreeEnabled ? await assembleTree() : undefined;

	// --- the status bar ------------------------------------------------------

	function refreshStatus(): void {
		if (tree === undefined || !ctxHasUi(current)) return;
		const text = renderStatus(tree.state.length);
		current.ui.setStatus(STATUS_KEY, text.length === 0 ? undefined : text);
	}

	// --- the tool layer ------------------------------------------------------

	const management = (): ManagementPorts => ({
		index,
		defaultLocation: config.defaultLocation,
		listFiles: (root) => {
			const walked = walkFiles(root, {
				skipHidden: false,
				ignoredDirectories: new Set<string>(),
				minDepth: 0,
			});
			return walked.ok
				? { ok: true, files: walked.files.map((file) => file.path) }
				: walked;
		},
		resolveRef: (baseDir, refPath) => {
			const resolved = resolveSkillFile(baseDir, refPath);
			return resolved.ok
				? { ok: true, path: resolved.path }
				: { ok: false, failure: resolved.failure };
		},
	});

	const deps: ToolDeps = { index: () => index, management };
	const treeDeps: SkillTreeToolDeps | undefined =
		tree === undefined ? undefined : { ...deps, tree };

	const tools = [
		defineListSkillsTool(deps),
		defineListSkillTagsTool(deps),
		defineListSkillFilesTool(deps),
		definePreviewSkillTool(deps),
		defineSearchSkillTool(deps),
		...(treeDeps === undefined
			? []
			: [defineImportSkillTool(treeDeps), defineCancelSkillTool(treeDeps)]),
		defineCreateSkillTool(deps),
		defineRenameSkillTool(deps),
		defineRemoveSkillTool(deps),
	];

	for (const tool of tools) {
		pi.registerTool({
			name: tool.name,
			label: tool.label,
			description: tool.description,
			parameters: tool.parameters,
			renderShell: LABEL_ONLY.has(tool.name) ? "self" : "default",
			async execute(_id, params, _signal, _onUpdate, ctx) {
				current = ctx;
				const outcome = tool.execute(params as Record<string, unknown>);
				if (WRITES.has(tool.name)) refreshIndex(ctx.cwd);
				refreshStatus();
				return {
					content: [{ type: "text" as const, text: outcome.content }],
					details: outcome.details,
					isError: outcome.isError,
				};
			},
			// The host draws the call slot above the result slot and keeps the
			// call slot after the result arrives, so the two take turns: the call
			// slot shows the pending title only while no result is settled, and
			// the result slot draws nothing while one is still partial.
			renderCall(args, theme, context) {
				if (context.isPartial === false) {
					return emptyCard();
				}
				const shown = args as Record<string, unknown>;
				return renderTitle(
					presentRow(undefined, {
						tool: tool.name,
						args: shown,
						expanded: context.expanded,
						measure: streamedAmount(shown, context.state),
					}),
					theme,
				);
			},
			renderResult(result, options, theme, context) {
				if (options.isPartial === true) {
					return emptyCard();
				}
				return renderCard(
					presentRow(payloadOf(result.details), {
						tool: tool.name,
						args: context.args as Record<string, unknown>,
						expanded: options.expanded,
						content: textOf(result.content),
					}),
					theme,
				);
			},
		});
	}

	// --- the four commands ---------------------------------------------------

	if (tree !== undefined) {
		const commands: readonly { name: CommandName; description: string }[] = [
			{ name: "loaded", description: "Show the loaded skill set" },
			{ name: "import", description: "Load or refresh skills by ID" },
			{ name: "cancel", description: "Unload skills by ID" },
			{ name: "clear", description: "Unload every loaded skill" },
		];

		for (const command of commands) {
			pi.registerCommand(`skill:${command.name}`, {
				description: command.description,
				async handler(args, ctx) {
					current = ctx;
					const message = runCommand(
						{
							tree,
							index: () => index,
							historyEnabled: () => config.historyEnabled,
							afterChange: refreshStatus,
						},
						command.name,
						args,
					);
					if (ctx.hasUI) ctx.ui.notify(message, "info");
				},
			});
		}
	}

	// --- the session hooks ---------------------------------------------------

	const handlers: ContextHandlers<ExtensionContext> = {
		start(ctx) {
			current = ctx;
			refreshIndex(ctx.cwd);
			reportLocationIssues(ctx, agentDir, config);
			tree?.start();
			refreshStatus();
		},
		navigate(ctx) {
			current = ctx;
			tree?.navigate();
			refreshStatus();
		},
		shutdown() {
			current = undefined;
		},
	};

	pi.on("before_agent_start", (event, ctx) => {
		current = ctx;
		refreshIndex(ctx.cwd);
		// Append to the prompt the host builds, rather than forcing a replacement:
		// a forced prompt freezes rendering, so a later handler's additions would
		// be dropped and the transcript would no longer match what was sent.
		event.systemPromptOptions.appendSystemPrompt = appendGuidance(
			event.systemPromptOptions.appendSystemPrompt,
			guidance,
		);
	});

	if (tree !== undefined) {
		pi.events.on(TAIL_PROMPT_READY_EVENT, () => {
			tree.start();
			refreshStatus();
		});
	}
	return handlers;
}

// ---------------------------------------------------------------------------
// helpers

function ctxHasUi(ctx: ExtensionContext | undefined): ctx is ExtensionContext {
	return ctx !== undefined && ctx.hasUI;
}

function reportText(reason: SkillTreeReport): string {
	return reason.kind === "fold-aborted"
		? `skill-tools: the commit log could not be folded (${reason.error}); using the stored copy.`
		: "skill-tools: history recording is off; changes enter no commit log.";
}

/** One index snapshot of the configured locations. */
function buildSnapshot(
	config: ResolvedConfig,
	agentDir: string,
	cwd: string,
	homeDir?: string,
): Index {
	return buildIndex({
		agentDir,
		cwd,
		homeDir,
		registry: { disable: config.disable, paths: config.paths },
	});
}

/** A skill's body, read whole and contained in its directory. */
function bodyOf(entry: RegistryEntry, refPath: string | undefined) {
	const resolved = resolveSkillFile(entry.baseDir, refPath);
	if (!resolved.ok) return { ok: false as const, failure: resolved.failure };
	const read = readSkillFile(resolved.path);
	if (!read.ok) return { ok: false as const, failure: read.failure };
	return { ok: true as const, path: resolved.path, text: read.text };
}

/** The amount seen so far for one call, kept across its repaints. */
interface SeenAmount {
	lines: number;
	bytes: number;
	/** Whether any content has arrived; a zero the call measured counts. */
	seen: boolean;
}

/**
 * The largest amount this call has produced, or nothing until a content
 * arrives.
 *
 * A repaint may hand back a shorter argument than the previous one, or drop
 * the field entirely, so each measurement only raises what the row reports.
 */
function streamedAmount(
	args: Record<string, unknown>,
	state: unknown,
): CardMeasure | undefined {
	const seen = measureSlot(state);
	if (typeof args.content === "string") {
		seen.seen = true;
		seen.lines = Math.max(seen.lines, countLines(args.content));
		seen.bytes = Math.max(seen.bytes, Buffer.byteLength(args.content, "utf8"));
	}
	return seen.seen ? { lines: seen.lines, bytes: seen.bytes } : undefined;
}

function measureSlot(state: unknown): SeenAmount {
	if (typeof state !== "object" || state === null) {
		return { lines: 0, bytes: 0, seen: false };
	}
	const holder = state as { measure?: SeenAmount };
	holder.measure ??= { lines: 0, bytes: 0, seen: false };
	return holder.measure;
}

/** The card's payload, if the result carries one this build understands. */
function payloadOf(details: unknown): TransportPayload | undefined {
	return isTransportPayload(details) ? details : undefined;
}

/** The model text a result carries, joined for the card. */
function textOf(
	content: readonly { readonly type: string; readonly text?: string }[],
): string {
	const texts: string[] = [];
	for (const part of content) {
		if (part.type === "text" && typeof part.text === "string") {
			texts.push(part.text);
		}
	}
	return texts.join("\n");
}

/** Report every configured path that could not become a location, once. */
function reportLocationIssues(
	ctx: ExtensionContext,
	agentDir: string,
	config: ResolvedConfig,
): void {
	if (!ctx.hasUI) return;
	const { issues } = resolveLocations({
		agentDir,
		cwd: ctx.cwd,
		registry: { disable: config.disable, paths: config.paths },
	});
	if (issues.length === 0) return;
	const lines = issues.map((issue) =>
		issue.reason === "reserved"
			? `${issue.id}: reserved by a built-in location`
			: `${issue.id}: not a valid location id`,
	);
	ctx.ui.notify(
		`skill-tools: ignoring configured discovery paths\n${lines.join("\n")}`,
		"warning",
	);
}
