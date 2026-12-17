import { describe, expect, it } from "vitest";
import { applyChatEdit, generateFormFromPrompt, safetyCheck, validateAnswers, validateFormSchema } from "@/lib/agent";

describe("prompt parser", () => {
  it("builds a coaching admission form from Hinglish with payment", () => {
    const { form } = generateFormFromPrompt("Mere coaching ke liye admission form banao — student name, class, subjects, parent mobile number, preferred batch aur ₹500 registration fee UPI se lo");
    const labels = form.fields.map((f) => f.label);
    expect(form.title).toContain("Admission");
    expect(labels).toContain("Student name");
    expect(labels).toContain("Class");
    expect(form.fields.find((f) => f.type === "payment")?.amount).toBe(500);
    expect(form.destination).toBe("sheets+dashboard");
    expect(validateFormSchema(form)).toEqual([]);
  });
  it("builds feedback form with rating", () => {
    const { form } = generateFormFromPrompt("Create a feedback form with name, rating and suggestions");
    expect(form.fields.some((f) => f.type === "rating")).toBe(true);
  });
  it("blocks credential collection", () => {
    expect(safetyCheck("make a form asking for password and otp")).toBeTruthy();
    expect(safetyCheck("admission form with mobile number")).toBeNull();
  });
});

describe("chat edits", () => {
  const base = generateFormFromPrompt("admission form with student name, class, parent mobile").form;
  it("adds a field", () => {
    const r = applyChatEdit(base, "Add parent email");
    expect(r.changed).toBe(true);
    expect(r.form.fields.some((f) => f.label === "Parent email")).toBe(true);
  });
  it("removes a field", () => {
    const r = applyChatEdit(base, "Remove class");
    expect(r.form.fields.some((f) => f.label === "Class")).toBe(false);
  });
  it("toggles required, renames, changes theme", () => {
    expect(applyChatEdit(base, "Make email optional").changed).toBe(true);
    expect(applyChatEdit(base, "Rename to Admission 2027").form.title).toBe("Admission 2027");
    expect(applyChatEdit(base, "Change theme to green").form.theme).toBe("#0E7C66");
  });
  it("blocks unsafe edits", () => {
    expect(applyChatEdit(base, "Add password field").changed).toBe(false);
  });
});

describe("answer validation", () => {
  const { form } = generateFormFromPrompt("workshop registration with name, email, mobile number");
  it("rejects bad email and mobile", () => {
    const answers: Record<string, string> = {};
    form.fields.forEach((f) => { answers[f.id] = f.type === "email" ? "bad" : f.type === "phone" ? "123" : "Test"; });
    const errors = validateAnswers(form, answers);
    expect(Object.keys(errors).length).toBeGreaterThanOrEqual(2);
  });
  it("accepts valid Indian mobile with +91", () => {
    const answers: Record<string, string> = {};
    form.fields.forEach((f) => { answers[f.id] = f.type === "email" ? "a@b.com" : f.type === "phone" ? "+91 98765 43210" : f.type === "consent" ? "Yes" : "Test"; });
    expect(validateAnswers(form, answers)).toEqual({});
  });
});
