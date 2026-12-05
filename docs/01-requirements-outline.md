# Skills Catalog — Requirements Outline

> Source: *Skills Catalog PRD* (Owner: Glenn Weigold, v0.1.0, draft).
> This document is our structured extraction of the PRD — *what* is being asked.
> The *how* lives in the design doc (next).

---

## The exercise, in one line

A ~4-hour, self-contained take-home: build a **shared Skills Catalog** where one
developer **publishes** a skill and another developer's **AI assistant discovers and
retrieves** it — intact, versioned — with *no manual file handoff*. **Thinking is
graded over volume shipped.**

---

## Glossary (running — grows as we build)

| Term | Meaning |
|---|---|
| **PRD** | Product Requirements Document — *what & why*, not *how*. The source PDF. |
| **FR** | Functional Requirement — a "the system must do X" feature. |
| **NFR** | Non-Functional Requirement — a *quality* (consistency, speed), not a feature. |
| **P0 / P1** | Priority tiers. P0 = MVP must-have (Phase 1). P1 = next (Phase 2). |
| **MCP** | Model Context Protocol — open standard for how an AI assistant calls external tools/data. |
| **Manifest** | The file carrying a skill's name + description + instruction body. |
| **Skill** | A reusable unit of AI-assistant instructions: manifest + optional supporting files. |
| **Catalog** | The shared store skills are published to and retrieved from. |
| **Append-only** | Storage that only ever adds; never overwrites or deletes. New version = new entry. |
| **Progressive disclosure** | Native skill behavior: assistant reads a skill's short description up front, loads the full body only when relevant. |

---

## 1. Problem (the "why")

- Skills live **only on the author's machine**. Sharing = hand-copying a file or repo.
- Result: **drift** — stale copies, divergent versions, no single source of truth,
  duplicated effort.
- The catalog is the **single source of truth** that lets a skill spread cleanly.

## 2. Personas

| Persona | Wants |
|---|---|
| **Developer 1** (author) | Publish once; available to others with zero further effort |
| **Developer 2** (consumer) | Ask their AI assistant → discover what exists → retrieve it, without contacting the author |

## 3. Functional Requirements (P0 — the core loop)

| Ref | Requirement | The contract that must hold |
|---|---|---|
| **FR-01** | **Publish** (manifest + optional supporting files) | Stored & available; **atomic validation** — missing name/description/body → rejected with explanation, **nothing partial stored** |
| **FR-02** | **Discover** via AI assistant, natural language | Returns matching skills (≥ name + description); **when nothing matches, says so clearly** |
| **FR-03** | **Retrieve** a named skill via AI assistant | Returned **complete and unchanged**; not-found → clear "not found" |
| **FR-04** | **Version** a skill | Re-publish same name → **new version, prior retained**; latest is default; **history visible**; earlier versions retrievable; malformed update rejected, existing untouched |

## 4. Non-Functional Requirements (each is really an acceptance test)

| NFR | Means | How they'll check |
|---|---|---|
| **Consistency** | Retrieved skill = published skill, byte-for-byte | Publish → retrieve → compare to original |
| **Assistant-mediated access** | Discover/retrieve happen **through an AI assistant on NL intent**, not only a human UI | Exercise via an assistant → **this is the thesis of the product** |
| **Responsiveness** | Fast enough to feel interactive in a conversation | Observe during normal exchange |

## 5. Explicitly OUT of scope (honor these — building them loses points)

- **Authentication / access control** (assume a trusted developer set)
- **De-duplication** of similar skills
- **No numeric SLOs** (latency/throughput/storage targets) prescribed

## 6. Hard constraints

- **~4 hours**, time-boxed. *Smaller coherent & working > larger broken.*
- **Self-contained**: runs on a reviewer's machine from a short **README**.
  → no cloud creds, no external DB to provision.

## 7. "Builder's choice" decisions (what is actually being graded)

| Decision | Our call | Rationale |
|---|---|---|
| **Access layer** | **MCP server** ✅ *(locked)* | Native idiom for "assistant acting on NL intent"; tool-agnostic; matches the thesis with least glue |
| **Storage** | *TBD (design)* — leaning filesystem or SQLite | Self-contained, no external service |
| **Versioning model** | *TBD* — append-only | Satisfies "prior retained / nothing overwritten" |
| **Integrity proof** | *TBD* — content hashing | Proves the Consistency NFR |
| **Search strategy** | *TBD* — keyword/substring over name+desc | Semantic search is Phase-2, not needed to prove the loop |
| **Manifest format** | *TBD* — markdown + frontmatter | Assistant-legible; ecosystem-native |

## 8. Key architectural insight — the "line" between layers

Two **sequential** layers, not one:

```
┌─ CATALOG ACCESS LAYER ──────────────────┐     ┌─ NATIVE SKILL LAYER ────────────┐
│ MCP tools:                               │     │ retrieved SKILL.md lands locally │
│   publish_skill(...)                     │ ──► │ harness reads its description    │
│   search_skills(need)  → candidates      │     │ model auto-invokes on match      │
│   get_skill(name[,ver]) → manifest+files │     │ (progressive disclosure)         │
└──────────────────────────────────────────┘     └──────────────────────────────────┘
         transport / librarian                            the skill being a skill
```

- The **access layer** is a *librarian* over skills you don't have yet. Native skill
  discovery structurally **cannot** see catalog skills — it only sees what is already
  local. So discovery/retrieval of catalog skills **must** be mediated by an explicit
  access layer (MCP).
- The MCP tool **transports** skills; it does **not** turn skills into tools. The payload
  crossing the wire is a skill; on retrieval it re-enters the native skill mechanism.
- It is **Create + Read + Search**, **not CRUD** — append-only, no update-in-place, no
  delete in P0. That immutability is what *guarantees* the Consistency NFR.

## 9. Scope boundaries for *our* build

- **P0 (build now):** FR-01 → FR-04 over an MCP access layer + versioned store + a README
  demo that drives it through an assistant.
- **P1 (name, don't build):** Phase-2 answer to their open question Q1 — e.g. semantic
  discovery, multi-assistant rendering, the install/update **lifecycle**.
- **Deliberately excluded:** auth, dedup, governance/review gates.
