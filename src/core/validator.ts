import { Manifest, ValidationError } from "./types.ts";

export const NAME_RE = /^[a-z0-9][a-z0-9-]*$/;

// Minimal frontmatter parser: a leading `---\n ... \n---\n` block of `key: value`
// lines, then the body. We only need three scalar string fields, so we parse by
// hand rather than add a YAML dependency. Quotes around values are stripped.
export function parseManifest(skillMarkdown: string): Manifest {
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/.exec(skillMarkdown);
  if (!match) {
    throw new ValidationError(
      "Skill is missing YAML frontmatter (expected a leading --- ... --- block with name and description).",
    );
  }
  const [, fm, rawBody] = match;

  const fields: Record<string, string> = {};
  for (const line of fm.split("\n")) {
    const kv = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line.trim());
    if (kv) {
      let value = kv[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      fields[kv[1]] = value;
    }
  }

  const name = (fields.name ?? "").trim();
  const description = (fields.description ?? "").trim();
  const body = rawBody.trim();

  if (!name) throw new ValidationError("Skill rejected: 'name' is required and must be non-empty.");
  if (!NAME_RE.test(name)) {
    throw new ValidationError(
      `Skill rejected: 'name' must match ${NAME_RE} (lowercase letters, digits, hyphens; e.g. release-note-draft). Got: '${name}'.`,
    );
  }
  if (!description) throw new ValidationError("Skill rejected: 'description' is required and must be non-empty.");
  if (!body) throw new ValidationError("Skill rejected: instruction body (after the frontmatter) is required and must be non-empty.");

  return { name, description, body };
}
