/**
 * The index: the built-in discovery paths, configured extra paths, the skills
 * Pi discovered for the inherited locations, and the frontmatter attached to
 * each entry.
 */
import { afterAll, describe, expect, it } from "vitest";
import {
	mkdirSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	buildIndex,
	collectTags,
	resolveLocations,
} from "../../src/discovery/registry";
import type { IndexInput } from "../../src/discovery/types";

const tmpDirs: string[] = [];

function tempDir(prefix: string): string {
	const dir = mkdtempSync(join(tmpdir(), prefix));
	tmpDirs.push(dir);
	return dir;
}

afterAll(() => {
	for (const dir of tmpDirs) {
		rmSync(dir, { recursive: true, force: true });
	}
});

/** Write `<root>/<name>/SKILL.md`; the block defaults to a minimal one. */
function writeSkill(
	root: string,
	name: string,
	block = `---\nname: ${name}\n---\n`,
): void {
	mkdirSync(join(root, name), { recursive: true });
	writeFileSync(join(root, name, "SKILL.md"), block);
}

/** Write `<parent>/<name>.md`: the single-file form. */
function writeSingleFile(
	parent: string,
	name: string,
	block = `---\nname: ${name}\n---\n`,
): void {
	mkdirSync(parent, { recursive: true });
	writeFileSync(join(parent, `${name}.md`), block);
}

function input(overrides: Partial<IndexInput> & { agentDir: string; cwd: string }) {
	return { homeDir: join(overrides.agentDir, ".."), ...overrides };
}

describe("buildIndex", () => {
	it("indexes the two scanned built-in locations", () => {
		const root = tempDir("discovery-builtins-");
		const agentDir = join(root, "agent");
		const cwd = join(root, "project");
		writeSkill(join(agentDir, "skills"), "alpha");
		writeSkill(join(cwd, ".pi", "skills"), "beta");

		const index = buildIndex(input({ agentDir, cwd }));

		expect(index.entries.map((entry) => entry.id)).toEqual([
			"global:alpha",
			"project:beta",
		]);
		expect(index.locations.map((location) => location.id)).toEqual([
			"global",
			"project",
			"package",
			"temp",
			"general",
		]);
		expect(index.locations[0]).toEqual({
			id: "global",
			roots: [join(agentDir, "skills"), join(root, ".agents", "skills")],
			writable: true,
			layout: "direct",
		});
		expect(index.locations[1]).toEqual({
			id: "project",
			roots: [join(cwd, ".pi", "skills")],
			writable: true,
			layout: "direct",
		});
		expect(index.locations[2]).toEqual({
			id: "package",
			roots: [
				join(agentDir, "npm", "node_modules"),
				join(cwd, ".pi", "npm", "node_modules"),
			],
			writable: false,
			layout: "units",
		});
		expect(index.locations[3]).toEqual({
			id: "temp",
			roots: [join(agentDir, "extensions")],
			writable: false,
			layout: "units",
		});
	});

	it("indexes the conventional agent and general skill roots", () => {
		const root = tempDir("discovery-home-roots-");
		const agentDir = join(root, ".pi", "agent");
		const cwd = join(root, "project");
		writeSkill(join(root, ".agents", "skills"), "hidden-home");
		writeSkill(join(root, ".agents", "skills"), "shared");
		writeSkill(join(agentDir, "skills"), "shared");
		writeSkill(join(root, "agents", "skills"), "general-home");

		const index = buildIndex(input({ agentDir, cwd, homeDir: root }));

		expect(index.entries.map((entry) => entry.id)).toContain("global:hidden-home");
		expect(index.entries.map((entry) => entry.id)).toContain("general:general-home");
		expect(index.entries.find((entry) => entry.name === "shared")?.filePath).toBe(
			join(agentDir, "skills", "shared", "SKILL.md"),
		);
		expect(index.locations.find((location) => location.id === "global")?.roots).toEqual([
			join(agentDir, "skills"),
			join(root, ".agents", "skills"),
		]);
		expect(index.locations.find((location) => location.id === "general")?.roots).toEqual([
			join(root, "agents", "skills"),
		]);
	});

	it("expands home and glob patterns into sorted, unique configured roots", () => {
		const root = tempDir("discovery-glob-roots-");
		const agentDir = join(root, "agent");
		const cwd = join(root, "project");
		writeSkill(join(root, "shared-a", "skills"), "from-a");
		writeSkill(join(root, "shared-b", "skills"), "from-b");
		writeSkill(join(root, "shared-b", "skills"), "wildcard");
		const pattern = "~/shared-?/skills";

		const index = buildIndex(input({
			agentDir,
			cwd,
			homeDir: root,
			registry: {
				paths: {
					custom: { writable: false, path: pattern },
					star: { writable: false, path: "~/shared-*/skills" },
				},
			},
		}));

		expect(index.locations.find((location) => location.id === "custom")?.roots).toEqual([
			join(root, "shared-a", "skills"),
			join(root, "shared-b", "skills"),
		]);
		expect(index.entries.map((entry) => entry.id)).toContain("custom:from-a");
		expect(index.entries.map((entry) => entry.id)).toContain("custom:from-b");
		expect(index.locations.find((location) => location.id === "star")?.roots).toEqual([
			join(root, "shared-a", "skills"),
			join(root, "shared-b", "skills"),
		]);
	});

	it("uses recursive globstar paths and skips unmatched configured roots", () => {
		const root = tempDir("discovery-globstar-");
		const agentDir = join(root, "agent");
		const cwd = join(root, "project");
		writeSkill(join(root, "deep", "nest", "skills"), "deep-skill");

		const index = buildIndex(input({
			agentDir,
			cwd,
			homeDir: root,
			registry: {
				paths: {
					deep: { writable: false, path: "~/deep/**/skills" },
					missing: { writable: false, path: "~/absent-*/skills" },
				},
			},
		}));

		expect(index.entries.map((entry) => entry.id)).toContain("deep:deep-skill");
		expect(index.locations.find((location) => location.id === "missing")?.roots).toEqual([]);
	});

	it("indexes a project's single-file skill", () => {
		const root = tempDir("discovery-project-single-");
		const skills = join(root, "project", ".pi", "skills");
		writeSingleFile(skills, "one-file");

		const index = buildIndex(
			input({ agentDir: join(root, "agent"), cwd: join(root, "project") }),
		);

		expect(index.entries.map((entry) => entry.id)).toEqual([
			"project:one-file",
		]);
		expect(index.entries[0].filePath).toBe(join(skills, "one-file.md"));
		expect(index.entries[0].baseDir).toBe(skills);
	});

	it("registers a configured extra path after the built-ins", () => {
		const root = tempDir("discovery-extra-");
		const extra = join(root, "extra");
		writeSkill(extra, "gamma");

		const index = buildIndex(
			input({
				agentDir: join(root, "agent"),
				cwd: join(root, "project"),
				registry: { paths: { extra: { writable: true, path: extra } } },
			}),
		);

		expect(index.entries.map((entry) => entry.id)).toEqual(["extra:gamma"]);
		expect(index.locations.at(-1)).toEqual({
			id: "extra",
			roots: [extra],
			writable: true,
			layout: "direct",
		});
	});

	it("orders configured paths by id after the built-ins", () => {
		const root = tempDir("discovery-extra-order-");
		const index = buildIndex(
			input({
				agentDir: join(root, "agent"),
				cwd: join(root, "project"),
				registry: {
					paths: {
						zeta: { writable: false, path: join(root, "z") },
						alpha: { writable: false, path: join(root, "a") },
					},
				},
			}),
		);
		expect(index.locations.map((location) => location.id)).toEqual([
			"global",
			"project",
			"package",
			"temp",
			"general",
			"alpha",
			"zeta",
		]);
	});

	it("indexes both package roots through the unit's skills directory", () => {
		const root = tempDir("discovery-package-roots-");
		const agentDir = join(root, "agent");
		const cwd = join(root, "project");
		writeSkill(join(agentDir, "npm", "node_modules", "pkg-a", "skills"), "from-agent");
		writeSkill(join(cwd, ".pi", "npm", "node_modules", "pkg-b", "skills"), "from-project");

		const index = buildIndex(input({ agentDir, cwd }));

		expect(index.entries.map((entry) => entry.id)).toEqual([
			"package:from-agent",
			"package:from-project",
		]);
		expect(index.entries[0].frontmatter).toEqual({ name: "from-agent" });
		expect(index.entries[0].baseDir).toBe(
			join(agentDir, "npm", "node_modules", "pkg-a", "skills", "from-agent"),
		);
	});

	it("takes the first package root when both hold the same name", () => {
		const root = tempDir("discovery-package-duplicate-");
		const agentDir = join(root, "agent");
		const cwd = join(root, "project");
		writeSkill(join(agentDir, "npm", "node_modules", "pkg-a", "skills"), "shared");
		writeSkill(join(cwd, ".pi", "npm", "node_modules", "pkg-b", "skills"), "shared");

		const index = buildIndex(input({ agentDir, cwd }));

		expect(index.entries.map((entry) => entry.id)).toEqual(["package:shared"]);
		expect(index.entries[0].baseDir).toBe(
			join(agentDir, "npm", "node_modules", "pkg-a", "skills", "shared"),
		);
	});

	it("indexes a unit's skill wrapped at the unit root", () => {
		const root = tempDir("discovery-unit-wrapped-");
		const agentDir = join(root, "agent");
		writeSkill(join(agentDir, "npm", "node_modules", "pkg-a"), "at-unit");

		const index = buildIndex(
			input({ agentDir, cwd: join(root, "project") }),
		);

		expect(index.entries.map((entry) => entry.id)).toEqual([
			"package:at-unit",
		]);
		expect(index.entries[0].baseDir).toBe(
			join(agentDir, "npm", "node_modules", "pkg-a", "at-unit"),
		);
	});

	it("indexes a unit's single-file skill", () => {
		const root = tempDir("discovery-unit-single-");
		const agentDir = join(root, "agent");
		const skills = join(agentDir, "npm", "node_modules", "pkg-a", "skills");
		writeSingleFile(skills, "one-file");

		const index = buildIndex(
			input({ agentDir, cwd: join(root, "project") }),
		);

		expect(index.entries.map((entry) => entry.id)).toEqual([
			"package:one-file",
		]);
		expect(index.entries[0].filePath).toBe(join(skills, "one-file.md"));
		expect(index.entries[0].baseDir).toBe(skills);
	});

	it("indexes the temp unit's skills directory", () => {
		const root = tempDir("discovery-temp-");
		const agentDir = join(root, "agent");
		writeSkill(
			join(agentDir, "extensions", "an-ext", "skills"),
			"temp-skill",
		);

		const index = buildIndex(input({ agentDir, cwd: join(root, "project") }));

		expect(index.entries.map((entry) => entry.id)).toEqual(["temp:temp-skill"]);
		expect(index.entries[0].baseDir).toBe(
			join(agentDir, "extensions", "an-ext", "skills", "temp-skill"),
		);
	});

	it("does not index a document nested deeper than the unit patterns", () => {
		const root = tempDir("discovery-deep-");
		const agentDir = join(root, "agent");
		const ext = join(agentDir, "extensions", "an-ext");
		writeSkill(
			join(ext, "node_modules", ".pnpm", "pkg", "node_modules", "pkg", "examples", "demo"),
			"deep",
		);
		writeSkill(join(ext, "skills"), "shallow");

		const index = buildIndex(input({ agentDir, cwd: join(root, "project") }));

		expect(index.entries.map((entry) => entry.id)).toEqual(["temp:shallow"]);
	});

	it("keeps a disabled location registered and out of the count", () => {
		const root = tempDir("discovery-disabled-");
		const agentDir = join(root, "agent");
		writeSkill(join(agentDir, "skills"), "alpha");
		writeSkill(join(root, "project", ".pi", "skills"), "beta");

		const index = buildIndex(
			input({
				agentDir,
				cwd: join(root, "project"),
				registry: { disable: ["global", "package", "temp"] },
			}),
		);

		expect(index.locations.map((location) => location.id)).toEqual([
			"global",
			"project",
			"package",
			"temp",
			"general",
		]);
		expect(index.locations.map((location) => location.disabled)).toEqual([
			true,
			undefined,
			true,
			true,
			undefined,
		]);
		expect(index.entries.map((entry) => entry.id)).toEqual(["project:beta"]);
	});

	it("does not let a configured path take over a built-in id", () => {
		const root = tempDir("discovery-collision-");
		const impostor = join(root, "impostor");
		writeSkill(impostor, "fake");

		const index = buildIndex(
			input({
				agentDir: join(root, "agent"),
				cwd: join(root, "project"),
				registry: { paths: { global: { writable: true, path: impostor } } },
			}),
		);

		expect(
			index.locations.filter((location) => location.id === "global"),
		).toHaveLength(1);
		expect(index.locations[0].roots).toEqual([
			join(root, "agent", "skills"),
			join(root, ".agents", "skills"),
		]);
		expect(index.entries).toEqual([]);
	});

	it("skips a directory without SKILL.md and a SKILL.md that is a directory", () => {
		const root = tempDir("discovery-shape-");
		const skills = join(root, "agent", "skills");
		mkdirSync(join(skills, "empty"), { recursive: true });
		writeSkill(skills, "real");
		mkdirSync(join(skills, "odd", "SKILL.md"), { recursive: true });

		const index = buildIndex(
			input({ agentDir: join(root, "agent"), cwd: join(root, "project") }),
		);

		expect(index.entries.map((entry) => entry.id)).toEqual(["global:real"]);
	});

	it("skips a directory whose name is not a legal skill name", () => {
		const root = tempDir("discovery-name-");
		const skills = join(root, "agent", "skills");
		writeSkill(skills, "good-name");
		writeSkill(skills, "Bad_Name");

		const index = buildIndex(
			input({ agentDir: join(root, "agent"), cwd: join(root, "project") }),
		);

		expect(index.entries.map((entry) => entry.id)).toEqual([
			"global:good-name",
		]);
	});

	it("skips a missing location directory", () => {
		const root = tempDir("discovery-missing-");
		const index = buildIndex(
			input({ agentDir: join(root, "agent"), cwd: join(root, "project") }),
		);
		expect(index.entries).toEqual([]);
		expect(index.locations).toHaveLength(5);
	});

	it("attaches frontmatter and fails closed to {} on a malformed block", () => {
		const root = tempDir("discovery-frontmatter-");
		const skills = join(root, "agent", "skills");
		writeSkill(
			skills,
			"good",
			"---\nname: good\ndescription: keeps metadata\n---\n# Body\n",
		);
		writeSkill(skills, "broken", "---\nname: [unclosed\n---\n");

		const index = buildIndex(
			input({ agentDir: join(root, "agent"), cwd: join(root, "project") }),
		);

		const byName = new Map(
			index.entries.map((entry) => [entry.name, entry.frontmatter]),
		);
		expect(byName.get("good")).toEqual({
			name: "good",
			description: "keeps metadata",
		});
		expect(byName.get("broken")).toEqual({});
	});

	it("sorts entries by location order, then name", () => {
		const root = tempDir("discovery-sort-");
		const skills = join(root, "agent", "skills");
		writeSkill(skills, "beta");
		writeSkill(skills, "alpha");
		writeSkill(join(root, "project", ".pi", "skills"), "alpha");

		const index = buildIndex(
			input({ agentDir: join(root, "agent"), cwd: join(root, "project") }),
		);

		expect(index.entries.map((entry) => entry.id)).toEqual([
			"global:alpha",
			"global:beta",
			"project:alpha",
		]);
	});

	it("follows a symlinked skill directory", () => {
		const root = tempDir("discovery-symlink-");
		const skills = join(root, "agent", "skills");
		const real = join(root, "elsewhere", "linked");
		writeSkill(join(root, "elsewhere"), "linked");
		mkdirSync(skills, { recursive: true });
		symlinkSync(real, join(skills, "linked"), "dir");

		const index = buildIndex(
			input({ agentDir: join(root, "agent"), cwd: join(root, "project") }),
		);

		expect(index.entries.map((entry) => entry.id)).toEqual(["global:linked"]);
		expect(index.entries[0].filePath).toBe(join(skills, "linked", "SKILL.md"));
	});

	it("keeps both skills when a name appears in two locations", () => {
		const root = tempDir("discovery-duplicate-");
		writeSkill(join(root, "agent", "skills"), "coding");
		writeSkill(join(root, "project", ".pi", "skills"), "coding");

		const index = buildIndex(
			input({ agentDir: join(root, "agent"), cwd: join(root, "project") }),
		);

		expect(index.entries.map((entry) => entry.id)).toEqual([
			"global:coding",
			"project:coding",
		]);
	});
});

describe("resolveLocations", () => {
	it("reports a configured id that collides with a built-in", () => {
		const root = tempDir("discovery-issue-reserved-");
		const resolved = resolveLocations(input({
			agentDir: join(root, "agent"),
			cwd: join(root, "project"),
			registry: { paths: { global: { writable: true, path: join(root, "x") } } },
		}));

		expect(resolved.issues).toEqual([{ id: "global", reason: "reserved" }]);
		expect(resolved.locations.map((location) => location.id)).toEqual([
			"global",
			"project",
			"package",
			"temp",
			"general",
		]);
		expect(resolved.locations[0].roots).toEqual([
			join(root, "agent", "skills"),
			join(root, ".agents", "skills"),
		]);
	});

	it("reports a configured id that cannot be spelled in an ID", () => {
		const root = tempDir("discovery-issue-invalid-");
		const resolved = resolveLocations(input({
			agentDir: join(root, "agent"),
			cwd: join(root, "project"),
			registry: {
				paths: { "Bad_Id": { writable: true, path: join(root, "bad") } },
			},
		}));

		expect(resolved.issues).toEqual([{ id: "Bad_Id", reason: "invalid" }]);
		expect(resolved.locations.map((location) => location.id)).toEqual([
			"global",
			"project",
			"package",
			"temp",
			"general",
		]);
	});

	it("reports every dropped path while keeping the valid ones", () => {
		const root = tempDir("discovery-issue-mixed-");
		const resolved = resolveLocations(input({
			agentDir: join(root, "agent"),
			cwd: join(root, "project"),
			registry: {
				paths: {
					zeta: { writable: false, path: join(root, "z") },
					temp: { writable: false, path: join(root, "t") },
					"No_Good": { writable: false, path: join(root, "n") },
				},
			},
		}));

		expect(resolved.issues).toEqual([
			{ id: "No_Good", reason: "invalid" },
			{ id: "temp", reason: "reserved" },
		]);
		expect(resolved.locations.map((location) => location.id)).toEqual([
			"global",
			"project",
			"package",
			"temp",
			"general",
			"zeta",
		]);
	});

	it("keeps a disabled configured path registered and marked", () => {
		const root = tempDir("discovery-disabled-extra-");
		const extra = join(root, "extra");
		writeSkill(extra, "gamma");
		const index = buildIndex(input({
			agentDir: join(root, "agent"),
			cwd: join(root, "project"),
			registry: {
				disable: ["extra"],
				paths: { extra: { writable: true, path: extra } },
			},
		}));

		expect(index.locations.at(-1)).toEqual({
			id: "extra",
			roots: [extra],
			writable: true,
			layout: "direct",
			disabled: true,
		});
		expect(index.entries).toEqual([]);
	});

	it("keeps the index unchanged by the issues", () => {
		const root = tempDir("discovery-issue-index-");
		const extra = join(root, "extra");
		writeSkill(extra, "gamma");
		const index = buildIndex(input({
			agentDir: join(root, "agent"),
			cwd: join(root, "project"),
			registry: {
				paths: {
					extra: { writable: true, path: extra },
					global: { writable: true, path: join(root, "impostor") },
				},
			},
		}));

		expect(index.entries.map((entry) => entry.id)).toEqual(["extra:gamma"]);
		expect(index.locations.at(-1)?.id).toBe("extra");
	});
});

describe("collectTags", () => {
	it("aggregates ids by metadata.tags, sorted and deduplicated", () => {
		const root = tempDir("discovery-tags-");
		const skills = join(root, "agent", "skills");
		writeSkill(
			skills,
			"alpha",
			"---\nname: alpha\nmetadata:\n  tags: [networking, pi, networking]\n---\n",
		);
		writeSkill(
			skills,
			"beta",
			"---\nname: beta\nmetadata:\n  tags: [networking]\n---\n",
		);
		writeSkill(skills, "gamma", "---\nname: gamma\n---\n");

		const index = buildIndex(
			input({ agentDir: join(root, "agent"), cwd: join(root, "project") }),
		);
		const tags = collectTags(index.entries);

		expect(Array.from(tags.keys())).toEqual(["networking", "pi"]);
		expect(tags.get("networking")).toEqual(["global:alpha", "global:beta"]);
		expect(tags.get("pi")).toEqual(["global:alpha"]);
	});
});
