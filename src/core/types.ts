export interface SkillFile {
  path: string;
  contentBase64: string;
}

export interface Manifest {
  name: string;
  description: string;
  body: string;
}

export interface StoredVersion {
  name: string;
  version: number;
  createdAt: string;
  manifest: Manifest;
  skillMarkdown: string;
  files: SkillFile[];
  checksums: Record<string, string>;
}

export interface VersionInfo {
  version: number;
  createdAt: string;
}

export interface SearchHit {
  name: string;
  description: string;
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}
