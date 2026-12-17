import { afterEach, describe, expect, it, vi } from "vitest";
import { generateFormFromPrompt, validateAnswers, validateFormSchema } from "@/lib/agent";
import { capacityError, createSheet, deliver, recordEntry, remaining } from "@/lib/intake";
import { KEY, seedState, TEMPLATES } from "@/lib/store";
import { parseDelimited, toCSV, toTSV } from "@/lib/sheets";
import { POST } from "@/app/api/razorpay/webhook/route";
import { NextRequest } from "next/server";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("form creation", () => {
  it("charges only the two paid templates and avoids substring matches", () => {
    const forms = TEMPLATES.map(t => generateFormFromPrompt(t.prompt).form);
    expect(forms.map(f => f.fields.find(x => x.type === "payment")?.amount)).toEqual([500, 999, undefined, undefined, undefined]);
    expect(forms[2].fields.some(f => f.type === "number")).toBe(false);
    expect(forms[3].fields.some(f => f.label === "Age")).toBe(false);
    expect(forms[4].fields.some(f => f.type === "rating")).toBe(false);
    for (const form of forms) expect(validateFormSchema(form)).toEqual([]);
  });

  it("keeps quoted values aligned and escapes spreadsheet formulas", () => {
    const rows = [["Name", "Subjects"], ['A "B"', "Maths, English\nScience"]];
    expect(parseDelimited(toCSV(rows))).toEqual(rows);
    expect(parseDelimited(toTSV(rows))).toEqual(rows);
    expect(toCSV([["=1+1"]])).toBe(`"'=1+1"`);
    expect(parseDelimited('Name,Course\nA,"unclosed')).toEqual([]);
  });
});

describe("registration and delivery", () => {
  it("counts group size, handles a missing quantity and enforces remaining capacity", () => {
    const state = seedState();
    const form = state.forms[1];
    const seats = form.fields[3].id;
    form.quantityFieldId = seats;
    form.limit = 3;
    const left = remaining(form, state.responses);
    expect(left).toBe(1);
    for (const n of ["", "0", "-1", "1.5", "2"]) expect(capacityError(form, { [seats]: n }, left)).toBeTruthy();
    expect(capacityError(form, { [seats]: "1" }, left)).toBeUndefined();
    const failed = recordEntry(state, form, { [seats]: "1" }, { outcome: "failed", method: "UPI" });
    expect(failed.response).toBeUndefined();
    expect(remaining(form, failed.next.responses)).toBe(1);
    const paid = recordEntry(failed.next, form, { [seats]: "1" }, { outcome: "paid", method: "UPI" });
    expect(remaining(form, paid.next.responses)).toBe(0);
    expect(paid.next.payments[0].responseId).toBe(paid.response?.id);
  });

  it("omits hidden answers and fees even when the hidden parent has a stale value", () => {
    const state = seedState();
    const form = state.forms[1];
    const [name, email,,, fee] = form.fields;
    email.condition = { fieldId: name.id, equals: "Yes" };
    fee.condition = { fieldId: email.id, equals: "old" };
    const answers = { [name.id]: "No", [email.id]: "old" };
    expect(validateAnswers(form, answers)[email.id]).toBeUndefined();
    const entry = recordEntry(state, form, answers);
    expect(entry.response?.answers).not.toHaveProperty(email.id);
    expect(entry.response?.paymentId).toBeUndefined();
    expect(entry.next.payments).toEqual(state.payments);
  });

  it("does not link an HTTP error or mark an unconfirmed Google append successful", async () => {
    const state = seedState();
    const form = state.forms[0];
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ error: "offline" }, { status: 502 }))
      .mockResolvedValueOnce(Response.json({ mode: "google", spreadsheetId: "sheet" }))
      .mockResolvedValueOnce(Response.json({ synced: true, simulated: true }))
      .mockResolvedValueOnce(Response.json({ synced: true, simulated: false }));
    vi.stubGlobal("fetch", fetcher);
    await expect(createSheet(form)).rejects.toThrow();
    form.sheet = await createSheet(form);
    const entry = recordEntry(state, form, { [form.fields[0].id]: "Test" }, { method: "UPI", outcome: "paid" });
    expect(entry.jobs.map(j => j.status)).toEqual(["queued", "queued"]);
    const storage = new Map([[KEY, JSON.stringify(entry.next)]]);
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
    const refresh = vi.fn();
    await deliver(entry.jobs[0], refresh);
    const row = JSON.parse(fetcher.mock.calls[2][1].body).row;
    expect(row[2]).toBe("Test");
    expect(row.slice(-6)).toEqual(["paid", entry.next.payments[0].orderId, entry.response?.paymentId, 500, "New", ""]);
    expect(refresh.mock.calls[0][0].syncJobs[0].status).toBe("failed");
    await deliver(entry.jobs[0], refresh);
    expect(refresh.mock.calls[1][0].syncJobs[0]).toMatchObject({ status: "synced", attempts: 2 });
  });

  it("records dynamic tiered payment amount and excludes hidden hoodie size when not selected", () => {
    const state = seedState();
    const { form } = generateFormFromPrompt("Shobhit University farewell registration form with 400 without hoodie and 750 with hoodie");
    const pkg = form.fields.find((f) => f.optionPrices)!;
    const size = form.fields.find((f) => f.label === "Hoodie size")!;
    const name = form.fields[0];
    const phone = form.fields.find((f) => f.type === "phone")!;

    const withoutHoodie = recordEntry(
      state,
      form,
      { [name.id]: "Riya", [phone.id]: "9876543210", [pkg.id]: "Without Hoodie (₹400)", [size.id]: "M" },
      { outcome: "paid", method: "UPI" }
    );
    expect(withoutHoodie.next.payments[0].amount).toBe(400);
    expect(withoutHoodie.response?.answers).not.toHaveProperty(size.id);

    const withHoodie = recordEntry(
      state,
      form,
      { [name.id]: "Aarav", [phone.id]: "9876543211", [pkg.id]: "With Hoodie (₹750)", [size.id]: "L" },
      { outcome: "paid", method: "UPI" }
    );
    expect(withHoodie.next.payments[0].amount).toBe(750);
    expect(withHoodie.response?.answers[size.id]).toBe("L");
  });

  it("charges per-selected-subject fee multiplied by checked subjects", () => {
    const state = seedState();
    const { form } = generateFormFromPrompt("back paper submission form, 2000 per subject");
    const subj = form.fields.find((f) => f.type === "checkboxes")!;
    const name = form.fields[0];
    const roll = form.fields[1];
    const phone = form.fields.find((f) => f.type === "phone")!;
    const entry = recordEntry(
      state,
      form,
      { [name.id]: "Karan", [roll.id]: "22010401", [phone.id]: "9876543210", [subj.id]: `${subj.options![0]}, ${subj.options![1]}, ${subj.options![2]}` },
      { outcome: "paid", method: "UPI" }
    );
    expect(entry.next.payments[0].amount).toBe(6000);
  });

  it("rejects real webhooks without a configured secret", async () => {
    vi.stubEnv("PAYMENT_MODE", "razorpay");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "");
    const res = await POST(new NextRequest("http://localhost/api/razorpay/webhook", { method: "POST", body: "{}" }));
    expect(res.status).toBe(503);
  });
});
