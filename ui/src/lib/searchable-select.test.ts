import { describe, expect, it } from "vitest";
import {
  fuzzyTextMatchesQuery,
  prepareProjectRepository,
  scoreFuzzyTextFields,
  scorePreparedProjectRepository,
  scoreProjectRepositoryMatch,
  type SearchableProjectRepository,
} from "./searchable-select";

function repo(fullName: string, connections: string[] = ["Andrecomp GitHub"]): SearchableProjectRepository {
  return { fullName, connections };
}

describe("scoreFuzzyTextFields / fuzzyTextMatchesQuery", () => {
  it("does not allow multiple query tokens to match the same overlapping word", () => {
    expect(fuzzyTextMatchesQuery("andrecomp/.github", "TOSTES-LAB/Andre-009987Comp")).toBe(false);
    expect(fuzzyTextMatchesQuery("andrecomp/agent-plugins", "TOSTES-LAB/Andre-009987Comp")).toBe(false);
    expect(fuzzyTextMatchesQuery("andrecomp setup", "andrecomp andrecomp")).toBe(false);

    expect(fuzzyTextMatchesQuery("TOSTES-LAB/Andre-009987Comp", "TOSTES-LAB/Andre-009987Comp")).toBe(true);
    expect(fuzzyTextMatchesQuery("andrecomp/andrecomp-docs", "TOSTES-LAB/Andre-009987Comp")).toBe(true);
    expect(fuzzyTextMatchesQuery("andrecomp andrecomp", "andrecomp andrecomp")).toBe(true);
  });

  it("still allows non-overlapping tokens within a compound word", () => {
    expect(fuzzyTextMatchesQuery("andrecomp", "andrecomp ai")).toBe(true);
    expect(fuzzyTextMatchesQuery("Thread 240", "Thread 240")).toBe(true);
  });

  it("ranks exact and prefix title matches ahead of secondary field matches", () => {
    const exactTitle = scoreFuzzyTextFields(
      [{ text: "Launch plan", weight: 0 }, { text: "PAP-10", weight: 10 }],
      "Launch plan",
    );
    const prefixTitle = scoreFuzzyTextFields(
      [{ text: "Launch plan v2", weight: 0 }, { text: "PAP-11", weight: 10 }],
      "Launch plan",
    );
    const secondaryOnly = scoreFuzzyTextFields(
      [{ text: "Weekly sync", weight: 0 }, { text: "Launch plan follow-up", weight: 20 }],
      "Launch plan",
    );

    expect(exactTitle).not.toBeNull();
    expect(prefixTitle).not.toBeNull();
    expect(secondaryOnly).not.toBeNull();
    expect(exactTitle!).toBeLessThan(prefixTitle!);
    expect(prefixTitle!).toBeLessThan(secondaryOnly!);
  });
});

describe("scoreProjectRepositoryMatch", () => {
  const catalog = [
    repo("acme/my-andrecomp-app", ["Acme GitHub"]),
    repo("cryppadotta/andrecomp-ceo", ["Cryppadotta GitHub"]),
    repo("other/unrelated", ["Andrecomp GitHub"]),
    repo("other/completely-different", ["Other GitHub"]),
    repo("andrecomp/.github"),
    repo("andrecomp/agent-plugins"),
    repo("andrecomp/agentcompanies.io"),
    repo("andrecomp/aixiv"),
    repo("andrecomp/my-andrecomp"),
    repo("TOSTES-LAB/Andre-009987Comp"),
    repo("andrecomp/andrecomp-content"),
    repo("andrecomp/andrecomp-docs"),
  ];

  function rank(query: string) {
    return catalog
      .map((entry, index) => ({
        fullName: entry.fullName,
        index,
        score: scorePreparedProjectRepository(prepareProjectRepository(entry), query),
      }))
      .filter((entry): entry is { fullName: string; index: number; score: number } => entry.score !== null)
      .sort((a, b) => a.score - b.score || a.index - b.index)
      .map((entry) => entry.fullName);
  }

  it("ranks partial repo query 'andrecomp' with exact match first, then repo prefix, repo substring, owner, and connection", () => {
    const results = rank("andrecomp");

    expect(results).not.toContain("other/completely-different");
    expect(results[0]).toBe("TOSTES-LAB/Andre-009987Comp");
    expect(results.slice(1, 4)).toEqual([
      "cryppadotta/andrecomp-ceo",
      "andrecomp/andrecomp-docs",
      "andrecomp/andrecomp-content",
    ]);

    const substringIndices = [
      results.indexOf("acme/my-andrecomp-app"),
      results.indexOf("andrecomp/my-andrecomp"),
    ];
    const ownerOnlyIndices = [
      results.indexOf("andrecomp/.github"),
      results.indexOf("andrecomp/agent-plugins"),
      results.indexOf("andrecomp/agentcompanies.io"),
      results.indexOf("andrecomp/aixiv"),
    ];
    const connectionOnlyIndex = results.indexOf("other/unrelated");

    for (const idx of substringIndices) {
      expect(idx).toBeGreaterThan(3);
      for (const ownerIdx of ownerOnlyIndices) {
        expect(idx).toBeLessThan(ownerIdx);
      }
    }
    for (const ownerIdx of ownerOnlyIndices) {
      expect(ownerIdx).toBeLessThan(connectionOnlyIndex);
    }
  });

  it("strictly filters and ranks full owner/repo query 'TOSTES-LAB/Andre-009987Comp'", () => {
    expect(rank("TOSTES-LAB/Andre-009987Comp")).toEqual([
      "TOSTES-LAB/Andre-009987Comp",
      "andrecomp/andrecomp-docs",
      "andrecomp/andrecomp-content",
      "andrecomp/my-andrecomp",
    ]);
  });

  it("handles case-insensitive owner/repo queries", () => {
    expect(rank("TOSTES-LAB/Andre-009987Comp")).toEqual([
      "TOSTES-LAB/Andre-009987Comp",
      "andrecomp/andrecomp-docs",
      "andrecomp/andrecomp-content",
      "andrecomp/my-andrecomp",
    ]);
  });

  it("supports trailing slash owner queries and leading slash repo queries", () => {
    const ownerResults = rank("andrecomp/");
    expect(ownerResults).toHaveLength(8);
    expect(ownerResults.every((name) => name.startsWith("andrecomp/"))).toBe(true);

    const repoOnlyResults = rank("/andrecomp");
    expect(repoOnlyResults).toEqual([
      "TOSTES-LAB/Andre-009987Comp",
      "cryppadotta/andrecomp-ceo",
      "andrecomp/andrecomp-docs",
      "andrecomp/andrecomp-content",
      "andrecomp/my-andrecomp",
      "acme/my-andrecomp-app",
    ]);
  });

  it("does not match unrelated org repos for space-separated 'andrecomp andrecomp' even with matching connection name", () => {
    const results = rank("andrecomp andrecomp");
    expect(results).toContain("TOSTES-LAB/Andre-009987Comp");
    expect(results).toContain("andrecomp/andrecomp-docs");
    expect(results).not.toContain("andrecomp/.github");
    expect(results).not.toContain("andrecomp/agent-plugins");
    expect(results).not.toContain("other/unrelated");
    expect(results[0]).toBe("TOSTES-LAB/Andre-009987Comp");
  });

  it("handles punctuation-only repo prefixes like 'andrecomp/.' without matching every repo", () => {
    expect(rank("andrecomp/.")).toEqual(["andrecomp/.github", "andrecomp/agentcompanies.io"]);
    expect(scoreProjectRepositoryMatch(repo("andrecomp/.github"), "andrecomp/.github")).toBe(0);
    expect(scoreProjectRepositoryMatch(repo("andrecomp/agent-plugins"), "andrecomp/.github")).toBeNull();
  });

  it("preserves lower-ranked cross-field searches spanning repository name or owner and connection", () => {
    const workService = repo("org/service", ["Work GitHub"]);
    const personalService = repo("org/service-personal", ["Personal GitHub"]);
    const directWorkService = repo("org/service-work", ["Personal GitHub"]);

    const directScore = scoreProjectRepositoryMatch(directWorkService, "service Work");
    const mixedRepoConnScore = scoreProjectRepositoryMatch(workService, "service Work");
    const mixedOwnerConnScore = scoreProjectRepositoryMatch(workService, "org Work");
    const nonMatchingScore = scoreProjectRepositoryMatch(personalService, "service Work");

    expect(directScore).not.toBeNull();
    expect(mixedRepoConnScore).not.toBeNull();
    expect(mixedOwnerConnScore).not.toBeNull();
    expect(nonMatchingScore).toBeNull();
    expect(directScore!).toBeLessThan(mixedRepoConnScore!);
    expect(mixedRepoConnScore!).toBeLessThan(mixedOwnerConnScore!);
  });
});
