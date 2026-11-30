import { promises as fs } from "node:fs";
import { join } from "node:path";
import { Manifest, SkillFile, StoredVersion, VersionInfo, SearchHit } from "./types.ts";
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
}
