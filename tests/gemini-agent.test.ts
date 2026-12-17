import { describe, expect, it, vi } from "vitest";
import { generateFormFromPrompt } from "@/lib/agent";
import {
  buildContextEnvelope, buildEditPrompt, callGeminiEdit, localFallbackEdit, parseAiEditResponse, resolveChatEdit, resolveFormGeneration,
} from "@/lib/geminiAgent";

const base = generateFormFromPrompt("admission form student name, class, subjects, parent mobile, preferred batch").form;
const geminiReply = (obj: unknown) => ({
  ok: true, status: 200,
  json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }),
}) as Response;

describe("Gemini structured edit/clarify", () => {
  it("parses clarify response for vague command", () => {
    const r = parseAiEditResponse(JSON.stringify({
      action: "clarify",
      question: "Subjects me kya change karna hai? Abhi Maths, Science, English, Social Science, Hindi, Computer Science hain.",
      options: ["Physics jodo", "Hindi hata do"],
    }), base);
    expect(r.action).toBe("clarify");
    if (r.action === "clarify") expect(r.options).toContain("Physics jodo");
  });
  it("parses edit, preserves IDs/status, validates schema", () => {
    const edited = JSON.parse(JSON.stringify(base));
    edited.fields.find((f: { label: string }) => f.label === "Subjects / course").options = ["Physics", "Chemistry"];
    edited.status = "published"; // AI must not change status
    const r = parseAiEditResponse(JSON.stringify({ action: "edit", form: edited, message: "Subjects badal diye." }), base);
    expect(r.action).toBe("edit");
    if (r.action === "edit") {
      expect(r.form.fields.find((f) => f.label === "Subjects / course")?.options).toEqual(["Physics", "Chemistry"]);
      expect(r.form.fields[0].id).toBe(base.fields[0].id);
      expect(r.form.status).toBe(base.status);
    }
  });
  it("rejects credential fields and invalid schemas", () => {
    const bad = JSON.parse(JSON.stringify(base));
    bad.fields.push({ id: "x", label: "OTP", type: "text", required: true });
    expect(() => parseAiEditResponse(JSON.stringify({ action: "edit", form: bad, message: "ok" }), base)).toThrow();
    const invalid = JSON.parse(JSON.stringify(base));
    invalid.fields.find((f: { label: string }) => f.label === "Class").options = ["Only one"];
    expect(() => parseAiEditResponse(JSON.stringify({ action: "edit", form: invalid, message: "ok" }), base)).toThrow();
    expect(() => parseAiEditResponse("not json", base)).toThrow();
  });
  it("builds prompt with clarification context", () => {
    const { system, user } = buildEditPrompt(base, "Physics aur Chemistry", {
      originalCommand: "subjects change karo", question: "Kaun se subjects?", answer: "Physics aur Chemistry",
    });
    expect(system).toContain("clarify");
    expect(user).toContain("subjects change karo");
    expect(user).toContain("Physics aur Chemistry");
  });
  it("calls Gemini REST with key header and JSON mode (mocked)", async () => {
    const fetchImpl = vi.fn(async () => geminiReply({ action: "clarify", question: "Kaun se subjects chahiye?" }));
    const r = await callGeminiEdit({ form: base, command: "subjects change karo", apiKey: "test-key", fetchImpl: fetchImpl as never });
    expect(r.action).toBe("clarify");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("generativelanguage.googleapis.com");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
    expect(JSON.parse(init.body as string).generationConfig.responseMimeType).toBe("application/json");
  });
  it("falls back to local parser when no key / API fails, labelled", async () => {
    const noKey = await resolveChatEdit({ form: base, command: "subjects change karo", env: { AI_MODE: "local" } as unknown as NodeJS.ProcessEnv });
    expect(noKey.mode).toBe("local-fallback");
    expect(noKey.action).toBe("clarify");
    const failing = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }) as Response);
    const r = await resolveChatEdit({
      form: base, command: "subjects me Physics jodo",
      env: { AI_MODE: "gemini", GEMINI_API_KEY: "k" } as unknown as NodeJS.ProcessEnv, fetchImpl: failing as never,
    });
    expect(r.mode).toBe("local-fallback");
    expect(r.action).toBe("edit");
  });
  it("local fallback completes clarification: subjects change karo -> Physics aur Chemistry", () => {
    const r = localFallbackEdit(base, "Physics aur Chemistry", {
      originalCommand: "subjects change karo", question: "Kaun se subjects?", answer: "Physics aur Chemistry",
    });
    expect(r.action).toBe("edit");
    if (r.action === "edit")
      expect(r.form.fields.find((f) => f.label === "Subjects / course")?.options).toEqual(["Physics", "Chemistry"]);
  });

  it("supports action=create and auto-merges multiple payment fields into tiered pricing", () => {
    const r = parseAiEditResponse(JSON.stringify({
      action: "create",
      message: "Farewell form ready.",
      steps: ["Created fields", "Linked hoodie pricing"],
      form: {
        title: "College Farewell Registration",
        description: "Register for farewell",
        theme: "#C33E0B",
        style: { template: "fest", surface: "tinted", font: "sans", radius: "pill", header: "banner" },
        fields: [
          { id: "n", label: "Student name", type: "text", required: true },
          { id: "p1", label: "Without Hoodie", type: "payment", required: true, amount: 400 },
          { id: "p2", label: "With Hoodie", type: "payment", required: true, amount: 750 },
        ],
      },
    }), base);
    expect(r.action).toBe("create");
    if (r.action === "create") {
      expect(r.form.fields.filter((f) => f.type === "payment")).toHaveLength(1);
      const tier = r.form.fields.find((f) => f.optionPrices);
      expect(tier?.optionPrices).toEqual({ "Without Hoodie (₹400)": 400, "With Hoodie (₹750)": 750 });
      expect(r.form.style?.template).toBe("fest");
    }
  });

  it("injects grounded niche RAG context and self-repairs 1-option dropdown responses", async () => {
    const { user } = buildEditPrompt(base, "ये सिर्फ बीटेक कंप्यूटर साइंस के लिए ही है");
    expect(user).toContain("RETRIEVED DOMAIN CONTEXT");
    expect(user).toContain("B.Tech CSE");

    const invalidOnce = JSON.parse(JSON.stringify(base));
    invalidOnce.fields.find((f: { label: string }) => f.label === "Class").options = ["Only one"];
    const validRepaired = JSON.parse(JSON.stringify(base));
    validRepaired.fields = validRepaired.fields.filter((f: { label: string }) => f.label !== "Class");
    validRepaired.style = { template: "classic", surface: "paper", font: "sans", radius: "rounded", header: "bar", badge: "B.Tech CSE" };

    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(geminiReply({ action: "edit", form: invalidOnce, message: "Restricted" }))
      .mockResolvedValueOnce(geminiReply({ action: "edit", form: validRepaired, message: "Removed redundant selector." }));

    const res = await callGeminiEdit({
      form: base,
      command: "ये सिर्फ बीटेक कंप्यूटर साइंस के लिए ही है",
      apiKey: "test-key",
      fetchImpl: fetchImpl as never,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(res.action).toBe("edit");
    expect(res.mode).toBe("gemini");
    if (res.action === "edit") {
      expect(res.form.style?.badge).toBe("B.Tech CSE");
    }
  });

  it("falls back Gemini -> OpenRouter while preserving pinned constraints, RAG, and chat history", async () => {
    const edited = JSON.parse(JSON.stringify(base));
    edited.title = "B.Tech CSE Admission";
    edited.style = { template: "classic", surface: "paper", font: "sans", radius: "rounded", header: "bar", badge: "B.Tech CSE" };
    const history = [
      { role: "you", text: "Make it for B.Tech CSE only" },
      { role: "agent", text: "[Gemini] Updated scope to B.Tech CSE." },
    ];

    const fetchImpl = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url.includes("generativelanguage.googleapis.com")) {
        return { ok: false, status: 429, json: async () => ({}) } as Response;
      }
      return {
        ok: true, status: 200,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify({ action: "edit", form: edited, message: "Renamed via OpenRouter." }) } }],
        }),
      } as Response;
    });

    const res = await resolveChatEdit({
      form: base,
      command: "Rename to B.Tech CSE Admission",
      history,
      env: { AI_MODE: "gemini", GEMINI_API_KEY: "g-key", OPENROUTER_API_KEY: "or-key" } as unknown as NodeJS.ProcessEnv,
      fetchImpl: fetchImpl as never,
    });

    expect(res.mode).toBe("openrouter");
    expect(res.attemptedProviders).toEqual(["gemini", "openrouter"]);
    expect(res.fallbackReason).toContain("429");
    const openRouterCall = fetchImpl.mock.calls.find(([u]) => String(u).includes("openrouter.ai"))!;
    const body = JSON.parse((openRouterCall[1] as unknown as RequestInit).body as string);
    expect(body.messages[1].content).toContain("PINNED SESSION CONTEXT");
    expect(body.messages[1].content).toContain("Make it for B.Tech CSE only");
    expect(body.messages[1].content).toContain("RETRIEVED DOMAIN CONTEXT");
  });

  it("preserves prior user turn context when falling back all the way to local RAG", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }) as Response);
    const res = await resolveChatEdit({
      form: base,
      command: "2000 per subject",
      history: [{ role: "you", text: "Add back paper subjects" }],
      env: { AI_MODE: "gemini", GEMINI_API_KEY: "g-key", OPENROUTER_API_KEY: "or-key" } as unknown as NodeJS.ProcessEnv,
      fetchImpl: fetchImpl as never,
    });
    expect(res.mode).toBe("local-fallback");
    expect(res.attemptedProviders).toEqual(["gemini", "openrouter", "local-fallback"]);
    expect(res.action).toBe("edit");
    if (res.action === "edit") {
      const pay = res.form.fields.find((f) => f.type === "payment");
      expect(pay?.amount).toBe(2000);
    }
  });

  it("supports OpenRouter fallback in resolveFormGeneration and buildContextEnvelope", async () => {
    const envWithScope = buildContextEnvelope({ ...base, limit: 50 }, "Add email", null, [{ role: "you", text: "hello" }]);
    expect(envWithScope.pinnedConstraints.some((c) => c.includes("Capacity limit: 50"))).toBe(true);

    const generated = JSON.parse(JSON.stringify(base));
    generated.title = "OpenRouter Workshop";
    const fetchImpl = vi.fn(async () => ({
      ok: true, status: 200,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ action: "create", form: generated, message: "Created via OpenRouter." }) } }],
      }),
    }) as Response);

    const out = await resolveFormGeneration({
      prompt: "Make a workshop form",
      env: { AI_MODE: "gemini", OPENROUTER_API_KEY: "or-key" } as unknown as NodeJS.ProcessEnv,
      fetchImpl: fetchImpl as never,
    });
    expect(out.mode).toBe("openrouter");
    expect(out.form.title).toBe("OpenRouter Workshop");
  });
});
