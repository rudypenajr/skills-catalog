import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { Catalog } from "../core/store.ts";
import { SkillFile, ValidationError } from "../core/types.ts";

type ToolResult = { text: string; structured?: unknown; isError?: boolean };

export async function doPublish(
  catalog: Catalog,
  args: { skillMarkdown: string; files?: SkillFile[] },
): Promise<ToolResult> {
  try {
    const res = await catalog.publish(args.skillMarkdown, args.files ?? []);
    return { text: `Published '${res.name}' as version ${res.version}.`, structured: res };
  } catch (e) {
    if (e instanceof ValidationError) return { text: e.message, isError: true };
    throw e; // unexpected → let the SDK surface it
  }
}

export async function doSearch(catalog: Catalog, args: { query: string }): Promise<ToolResult> {
  const matches = await catalog.search(args.query);
  if (matches.length === 0) {
    return { text: `No matching skills found for "${args.query}".`, structured: { matches: [] } };
  }
  const text = matches.map((m) => `- ${m.name}: ${m.description}`).join("\n");
  return { text, structured: { matches } };
}

export async function doGet(catalog: Catalog, args: { name: string; version?: number }): Promise<ToolResult> {
  const got = await catalog.getSkill(args.name, args.version);
  if (!got) {
    const which = args.version ? `'${args.name}' version ${args.version}` : `'${args.name}'`;
    return { text: `Skill ${which} not found.`, isError: true };
  }
  return { text: `Retrieved '${got.name}' version ${got.version}.`, structured: got };
}

export async function doListVersions(catalog: Catalog, args: { name: string }): Promise<ToolResult> {
  const hist = await catalog.listVersions(args.name);
  if (!hist) return { text: `Skill '${args.name}' not found.`, isError: true };
  const text = `Versions of '${args.name}': ` + hist.versions.map((v) => `v${v.version} (${v.createdAt})`).join(", ") + `; latest v${hist.latest}.`;
  return { text, structured: { name: args.name, ...hist } };
}

function render(r: ToolResult) {
  const out: any = { content: [{ type: "text", text: r.text }] };
  if (r.structured !== undefined) out.structuredContent = r.structured;
  if (r.isError) out.isError = true;
  return out;
}

export function buildServer(catalog: Catalog): McpServer {
  const server = new McpServer({ name: "skills-catalog", version: "0.1.0" });

  server.registerTool(
    "publish_skill",
    {
      description: "Publish a skill (a SKILL.md manifest + optional supporting files) to the shared catalog. Re-publishing an existing name creates a new version; prior versions are retained.",
      inputSchema: {
        skillMarkdown: z.string().describe("The full SKILL.md: YAML frontmatter with name + description, then the instruction body."),
        files: z.array(z.object({ path: z.string(), contentBase64: z.string() })).optional()
          .describe("Optional supporting files, each as a repo-relative path + base64 content."),
      },
    },
    async (args) => render(await doPublish(catalog, args)),
  );

  server.registerTool(
    "search_skills",
    {
      description: "Find published skills matching a described need, in natural language. Returns name + description for each match, or says clearly when nothing matches.",
      inputSchema: { query: z.string().describe("The need, in natural language, e.g. 'writing release notes'.") },
    },
    async (args) => render(await doSearch(catalog, args)),
  );

  server.registerTool(
    "get_skill",
    {
      description: "Retrieve a published skill by name, complete and unchanged. Returns the latest version by default; pass `version` for an earlier one.",
      inputSchema: {
        name: z.string().describe("The skill's unique name, e.g. release-note-draft."),
        version: z.number().int().positive().optional().describe("Specific version; omit for latest."),
      },
    },
    async (args) => render(await doGet(catalog, args)),
  );

  server.registerTool(
    "list_skill_versions",
    {
      description: "List the version history of a named skill, oldest to newest, and which version is latest.",
      inputSchema: { name: z.string().describe("The skill's unique name.") },
    },
    async (args) => render(await doListVersions(catalog, args)),
  );

  return server;
}
