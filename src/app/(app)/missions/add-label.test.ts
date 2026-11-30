import { describe, expect, it } from "vitest";
import { addMissionLabel } from "./add-label";

describe("the add-mission button", () => {
  it("says AN before a vowel", () => {
    expect(addMissionLabel("Enjoyment")).toBe("+ ADD AN ENJOYMENT MISSION");
    expect(addMissionLabel("Amplify")).toBe("+ ADD AN AMPLIFY MISSION");
  });
  it("says A before a consonant", () => {
    expect(addMissionLabel("Bond")).toBe("+ ADD A BOND MISSION");
    expect(addMissionLabel("Goal")).toBe("+ ADD A GOAL MISSION");
  });
});
