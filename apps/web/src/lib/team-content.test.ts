import { expect, test } from "bun:test";

import { teamCopy, teamMembers } from "@/lib/team-content";

test("each new locale has its own team, profiles and governance copy", () => {
  const english = teamCopy("en");
  for (const locale of ["zht", "id", "vi", "ko", "ms", "fil"] as const) {
    const copy = teamCopy(locale);
    for (const field of ["title", "intro", "governance", "consensus", "attribution"] as const) {
      expect(copy[field]).toBeTruthy();
      expect(copy[field]).not.toBe(english[field]);
    }
    for (const { id } of teamMembers) {
      expect(copy.profiles[id]).toBeTruthy();
      expect(copy.profiles[id]).not.toBe(english.profiles[id]);
    }
    expect(copy.rules).toHaveLength(3);
    copy.rules.forEach((rule, index) => {
      expect(rule).toBeTruthy();
      expect(rule).not.toBe(english.rules[index]);
    });
  }
});
