import { promises as fs } from "node:fs";
import { join, resolve, sep, isAbsolute } from "node:path";
import { Manifest, SkillFile, StoredVersion, VersionInfo, SearchHit, ValidationError } from "./types.ts";
import { parseManifest } from "./validator.ts";
import { sha256 } from "./checksum.ts";

export class Catalog {
  constructor(private readonly root: string) {}

  private skillDir(name: string) {
    return join(this.root, "skills", name);
  }

  private async currentLatest(name: string): Promise<number> {
    try {
      const raw = await fs.readFile(join(this.skillDir(name), "latest.json"), "utf8");
      return JSON.parse(raw).latest as number;
    } catch {
      return 0; // no such skill yet
    }
  }

  async publish(
    skillMarkdown: string,
    files: SkillFile[] = [],
  ): Promise<{ name: string; version: number; createdAt: string }> {
    // 1. Validate FIRST — throws ValidationError before any filesystem mutation.
    const manifest: Manifest = parseManifest(skillMarkdown);

    // reject unsafe supporting-file paths before any filesystem mutation
    const filesRootNominal = resolve(this.root, "__validate__", "files");
    for (const f of files) {
      const abs = resolve(filesRootNominal, f.path);
      if (isAbsolute(f.path) || (abs !== filesRootNominal && !abs.startsWith(filesRootNominal + sep))) {
        throw new ValidationError(`Skill rejected: unsafe supporting-file path '${f.path}'.`);
      }
    }

    // 2. Decide the new version number.
    const prev = await this.currentLatest(manifest.name);
    const version = prev + 1;
    const createdAt = new Date().toISOString();

    // 3. Stage the whole version under a TOP-LEVEL temp dir (outside skills/),
    //    then atomically rename into place. Nothing touches skills/<name>/ until
    //    the version is fully staged, so no failure mode leaves a partial dir.
    const staged = join(this.root, `.staging-${manifest.name}-v${version}-${process.pid}`);
    const final = join(this.skillDir(manifest.name), `v${version}`);
    await fs.rm(staged, { recursive: true, force: true });
    await fs.mkdir(join(staged, "files"), { recursive: true });

    const checksums: Record<string, string> = {};

    await fs.writeFile(join(staged, "SKILL.md"), skillMarkdown, "utf8");
    checksums["SKILL.md"] = sha256(skillMarkdown);

    for (const f of files) {
      const buf = Buffer.from(f.contentBase64, "base64");
      const dest = join(staged, "files", f.path);
      await fs.mkdir(join(dest, ".."), { recursive: true });
      await fs.writeFile(dest, buf);
      checksums[`files/${f.path}`] = sha256(buf);
    }

    await fs.writeFile(
      join(staged, "manifest.json"),
      JSON.stringify({ name: manifest.name, description: manifest.description, version, createdAt, checksums }, null, 2),
      "utf8",
    );

    // 4. Atomic promote: create the skills/<name>/ parent only now (after staging
    //    succeeded), then rename staged → vN (the version becomes visible all-or-nothing).
    const dir = this.skillDir(manifest.name);
    await fs.mkdir(dir, { recursive: true });
    await fs.rename(staged, final);

    // 5. Flip the latest pointer LAST.
    await fs.writeFile(join(dir, "latest.json"), JSON.stringify({ latest: version }), "utf8");

    return { name: manifest.name, version, createdAt };
  }

  async getSkill(name: string, version?: number): Promise<StoredVersion | null> {
    const v = version ?? (await this.currentLatest(name));
    if (!v) return null;
    const vdir = join(this.skillDir(name), `v${v}`);
    let manifestRaw: string;
    let skillMarkdown: string;
    try {
      manifestRaw = await fs.readFile(join(vdir, "manifest.json"), "utf8");
      skillMarkdown = await fs.readFile(join(vdir, "SKILL.md"), "utf8");
    } catch {
      return null; // version dir missing
    }
    const meta = JSON.parse(manifestRaw) as {
      name: string; description: string; version: number; createdAt: string; checksums: Record<string, string>;
    };

    const files: SkillFile[] = [];
    const filesDir = join(vdir, "files");
    const entries = await this.walk(filesDir, filesDir);
    for (const rel of entries) {
      const buf = await fs.readFile(join(filesDir, rel));
      files.push({ path: rel, contentBase64: buf.toString("base64") });
    }

    // Reconstruct the manifest triple from the stored SKILL.md via the same parse
    // used on publish, so body/description are exactly what was stored.
    const manifest = parseManifest(skillMarkdown);

    return { name: meta.name, version: meta.version, createdAt: meta.createdAt, manifest, skillMarkdown, files, checksums: meta.checksums };
  }

  async listVersions(name: string): Promise<{ versions: VersionInfo[]; latest: number } | null> {
    const latest = await this.currentLatest(name);
    if (!latest) return null;
    const versions: VersionInfo[] = [];
    for (let v = 1; v <= latest; v++) {
      try {
        const raw = await fs.readFile(join(this.skillDir(name), `v${v}`, "manifest.json"), "utf8");
        versions.push({ version: v, createdAt: JSON.parse(raw).createdAt });
      } catch {
        // skip a gap defensively; append-only means this normally never happens
      }
    }
    return { versions, latest };
  }

  // Recursively list files under `dir`, returning paths relative to `base`.
  private async walk(dir: string, base: string): Promise<string[]> {
    let out: string[] = [];
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return out; // no files/ dir
    }
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isDirectory()) out = out.concat(await this.walk(full, base));
      else out.push(full.slice(base.length + 1));
    }
    return out;
  }

  async search(query: string): Promise<SearchHit[]> {
    const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
    if (terms.length === 0) return [];

    const skillsRoot = join(this.root, "skills");
    let names: string[];
    try {
      names = (await fs.readdir(skillsRoot, { withFileTypes: true }))
        .filter((e) => e.isDirectory())
        .map((e) => e.name);
    } catch {
      return []; // nothing published yet
    }

    const scored: { hit: SearchHit; score: number }[] = [];
    for (const name of names) {
      const stored = await this.getSkill(name); // latest
      if (!stored) continue;
      const haystack = `${stored.manifest.name} ${stored.manifest.description}`.toLowerCase();
      const score = terms.reduce((n, t) => (haystack.includes(t) ? n + 1 : n), 0);
      if (score > 0) {
        scored.push({ hit: { name: stored.manifest.name, description: stored.manifest.description }, score });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.map((s) => s.hit);
  }
}
