import { describe, expect, it } from "vitest";
import { isEmail, readAnswer, readCommand, type Field } from "@/lib/onboard";

const ok = (f: Field, t: string) => { const r = readAnswer(f, t); return "ok" in r ? r.ok : "again"; };

describe("sign-up answers", () => {
  it.each([["Asha", "Asha"], ["my name is Ravi Kumar.", "Ravi Kumar"], ["I'm Zoya", "Zoya"], ["mera naam Imran hai", "Imran"], ["Imani", "Imani"]])("name: %s", (t, name) => expect(ok("name", t)).toEqual({ name }));
  it.each([
    ["Vegetarian", "veg"], ["pure veg", "veg"], ["i don't eat meat", "veg"], ["chicken nahi", "veg"], ["veg but eggs are fine", "eggetarian"], ["eggs yes, no meat", "eggetarian"], ["Vegetarian plus eggs", "eggetarian"],
    ["veg, no eggs", "veg"], ["jain", "jain"], ["I eat everything", "nonveg"], ["chicken and fish", "nonveg"], ["non-veg", "nonveg"],
  ])("diet: %s", (t, diet) => expect(ok("diet", t)).toEqual({ diet }));
  it("vegan also keeps out dairy and egg", () => expect(ok("diet", "I'm vegan")).toEqual({ diet: "veg", allergens: ["dairy", "egg"] }));
  it.each(["everything except pork", "whatever", "I don't eat eggs"])("asks again about the diet: %s", (t) => expect(ok("diet", t)).toBe("again"));
  it.each([
    ["none", []], ["No allergies", []], ["I'm not allergic to anything", []], ["I'm allergic to peanuts and milk", ["dairy", "peanut"]], ["Peanut, Tree nuts", ["peanut", "tree_nut"]], ["sesame", ["sesame"]], ["Shellfish", ["shellfish"]],
  ])("allergies: %s", (t, allergens) => expect(ok("allergens", t)).toEqual({ allergens }));
  it.each(["i dont think so really", "??"])("never guesses about an allergy: %s", (t) => expect(ok("allergens", t)).toBe("again"));
  it("city", () => { expect(ok("city", "I live in Bangalore")).toEqual({ city: "Bengaluru" }); expect(ok("city", "new delhi")).toEqual({ city: "Delhi" }); expect(ok("city", "Kolkata")).toBe("again"); });
  it("budget", () => { expect(ok("budget", "around 1,500 rupees")).toEqual({ budget: 1500 }); expect(ok("budget", "1.5k")).toEqual({ budget: 1500 }); expect(ok("budget", "No budget")).toEqual({ budget: null }); expect(ok("budget", "lots")).toBe("again"); });
  it("address and email", () => { expect(ok("address", "<b>x</b>")).toBe("again"); expect(isEmail("a@b.co")).toBe(true); expect(isEmail("a@b")).toBe(false); });
});

describe("requests the app answers itself", () => {
  it.each([
    ["my profile", { kind: "profile" }], ["Change my address to 4 Park Road", { kind: "profile", field: "address", value: "4 Park Road" }], ["update my allergies", { kind: "profile", field: "allergens", value: undefined }],
    ["remove peanut from my allergies", { kind: "profile", field: "allergens" }], ["Log out", { kind: "logout" }], ["log in", { kind: "login" }], ["I want to login to my account", { kind: "login" }], ["I already have an account", { kind: "login" }], ["invite friends", { kind: "invite" }], ["save my account", { kind: "save" }], ["please log me out", { kind: "logout" }],
  ])("%s", (t, want) => expect(readCommand(t)).toEqual(want));
  it.each(["biryani and log out", "change my order", "make it two", "yes", "something under my budget", "change the address on my order"])("leaves to Genie: %s", (t) => expect(readCommand(t)).toBeNull());
});

it.each(["use in claude", "use in ChatGPT", "connect gemini", "Use in other AI apps", "connect to cursor", "mcp token"])("opens the connect card for '%s'", (t) => {
  expect(readCommand(t)).toEqual({ kind: "connect" });
});
it.each(["order from Desi Kitchen 74", "use my usual address", "order from another restaurant"])("leaves '%s' to Genie", (t) => {
  expect(readCommand(t)?.kind).not.toBe("connect");
});
