import { describe, expect, it } from "vitest";
import { applyChatEdit, generateFormFromPrompt, normalizeHindiNumbers, safetyCheck, validateAnswers, validateFormSchema } from "@/lib/agent";
import { resolvePaymentAmount } from "@/lib/payments";
import { formSurfaceVars } from "@/lib/themes";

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

describe("Hindi / Hinglish chat edits", () => {
  const base = generateFormFromPrompt("admission form with student name, class, subjects, parent mobile number").form;
  const labels = (f: typeof base) => f.fields.map((x) => x.label);

  it("screenshot: 'remove parents section' removes ALL parent fields", () => {
    expect(labels(base)).toContain("Parent / guardian name");
    expect(labels(base)).toContain("Parent mobile number");
    const r = applyChatEdit(base, "remove parents section");
    expect(r.changed).toBe(true);
    expect(labels(r.form).some((l) => /parent|guardian/i.test(l))).toBe(false);
    expect(labels(r.form)).toContain("Student name");
  });
  it("screenshot: 'parents mobile number hata do' removes only parent mobile", () => {
    const r = applyChatEdit(base, "parents mobile number hata do");
    expect(r.changed).toBe(true);
    expect(labels(r.form)).not.toContain("Parent mobile number");
    expect(labels(r.form)).toContain("Parent / guardian name");
  });
  it("Devanagari removal: अभिभावक मोबाइल नंबर हटा दो / माता-पिता सेक्शन हटाओ", () => {
    const r1 = applyChatEdit(base, "अभिभावक मोबाइल नंबर हटा दो");
    expect(labels(r1.form)).not.toContain("Parent mobile number");
    const r2 = applyChatEdit(base, "माता-पिता सेक्शन हटाओ");
    expect(labels(r2.form).some((l) => /parent|guardian/i.test(l))).toBe(false);
  });
  it("removal verbs and synonyms: pata hatao, ईमेल निकाल दो, class delete karo", () => {
    const withAddress = applyChatEdit(base, "address jodo").form;
    expect(labels(withAddress)).toContain("Address / city");
    expect(labels(applyChatEdit(withAddress, "pata hatao").form)).not.toContain("Address / city");
    expect(labels(applyChatEdit(base, "ईमेल निकाल दो").form)).not.toContain("Email address");
    expect(labels(applyChatEdit(base, "class delete karo").form)).not.toContain("Class");
    expect(labels(applyChatEdit(base, "विषय हटा दो").form)).not.toContain("Subjects / course");
  });
  it("add: email jodo, पता जोड़ो, photo add karo, shulk jodo", () => {
    const noEmail = applyChatEdit(base, "email hata do").form;
    expect(labels(applyChatEdit(noEmail, "email jodo").form)).toContain("Email address");
    expect(labels(applyChatEdit(base, "पता जोड़ो").form)).toContain("Address / city");
    expect(labels(applyChatEdit(base, "photo add karo").form)).toContain("Upload photo");
    const fee = applyChatEdit(base, "₹500 shulk jodo");
    expect(fee.form.fields.find((f) => f.type === "payment")?.amount).toBe(500);
  });
  it("required/optional: email zaroori karo, मोबाइल अनिवार्य करो, class optional karo", () => {
    const r1 = applyChatEdit(base, "email zaroori karo");
    expect(r1.form.fields.find((f) => f.label === "Email address")?.required).toBe(true);
    const r2 = applyChatEdit(base, "मोबाइल अनिवार्य करो");
    expect(r2.form.fields.find((f) => f.label === "Parent mobile number")?.required).toBe(true);
    const r3 = applyChatEdit(base, "class optional karo");
    expect(r3.form.fields.find((f) => f.label === "Class")?.required).toBe(false);
  });
  it("rename/theme/publish: naam badlo, rang badlo hara, publish karo", () => {
    expect(applyChatEdit(base, "naam badlo Admission 2027").form.title).toBe("Admission 2027");
    expect(applyChatEdit(base, "नाम बदलो दाखिला 2027").form.title).toBe("दाखिला 2027");
    expect(applyChatEdit(base, "rang badlo hara").form.theme).toBe("#0E7C66");
    expect(applyChatEdit(base, "रंग बदलो नीला").form.theme).toBe("#1D6FB8");
    expect(applyChatEdit(base, "publish karo").form.status).toBe("published");
    expect(applyChatEdit(base, "प्रकाशित करो").form.status).toBe("published");
  });
});

describe("natural commands: options and broader edits", () => {
  const base = generateFormFromPrompt("admission form student name, class, subjects, parent mobile, preferred batch, ₹500 registration fee").form;
  const field = (f: typeof base, label: string) => f.fields.find((x) => x.label === label);

  it("screenshot: 'subjects change karo' clarifies with current options, no generic fallback", () => {
    for (const cmd of ["subjects change karo", "subjects badlo", "विषय बदलो"]) {
      const r = applyChatEdit(base, cmd);
      expect(r.changed).toBe(false);
      expect(r.reply).toContain("Subjects / course");
      expect(r.reply).toContain("Maths");
      expect(r.reply).toContain("Physics jodo");
    }
  });
  it("option add/remove/set/rename", () => {
    expect(field(applyChatEdit(base, "subjects me Physics jodo").form, "Subjects / course")?.options).toContain("Physics");
    expect(field(applyChatEdit(base, "विषय में Physics शामिल करो").form, "Subjects / course")?.options).toContain("Physics");
    expect(field(applyChatEdit(base, "Hindi hata do").form, "Subjects / course")?.options).not.toContain("Hindi");
    expect(field(applyChatEdit(base, "Hindi निकाल दो").form, "Subjects / course")?.options).not.toContain("Hindi");
    expect(field(applyChatEdit(base, "subjects ko Maths, Physics, Chemistry kar do").form, "Subjects / course")?.options)
      .toEqual(["Maths", "Physics", "Chemistry"]);
    expect(field(applyChatEdit(base, "batch me Night jodo").form, "Preferred batch")?.options).toContain("Night");
    expect(applyChatEdit(base, "class me Class 9 jodo").changed).toBe(false); // already exists
    expect(field(applyChatEdit(base, "class me Class 5 jodo").form, "Class")?.options).toContain("Class 5");
    expect(field(applyChatEdit(base, "Maths ko Mathematics karo").form, "Subjects / course")?.options).toContain("Mathematics");
  });
  it("field type, placeholder, help, description", () => {
    expect(field(applyChatEdit(base, "email ko short text karo").form, "Email address")?.type).toBe("text");
    expect(field(applyChatEdit(base, "class ko radio karo").form, "Class")?.type).toBe("radio");
    expect(field(applyChatEdit(base, "class ko checkbox karo").form, "Class")?.type).toBe("checkboxes");
    expect(field(applyChatEdit(base, "parent mobile ko number field karo").form, "Parent mobile number")?.type).toBe("number");
    expect(field(applyChatEdit(base, "student name ka placeholder 'Apna naam likho' karo").form, "Student name")?.placeholder).toBe("Apna naam likho");
    expect(field(applyChatEdit(base, "email ke neeche help text jodo 'Sahi email likho'").form, "Email address")?.help).toBe("Sahi email likho");
    expect(applyChatEdit(base, "form ka description badlo Admission open hai").form.description).toBe("Admission open hai");
  });
  it("reorder, duplicate, fee amount", () => {
    const up = applyChatEdit(base, "email ko upar karo").form.fields.map((f) => f.label);
    expect(up.indexOf("Email address")).toBeLessThan(base.fields.findIndex((f) => f.label === "Email address"));
    const after = applyChatEdit(base, "class ko student name ke baad lao").form.fields.map((f) => f.label);
    expect(after.indexOf("Class")).toBe(after.indexOf("Student name") + 1);
    expect(applyChatEdit(base, "email duplicate karo").form.fields.some((f) => f.label === "Email address (copy)")).toBe(true);
    expect(field(applyChatEdit(base, "registration fee 1000 karo").form, "Registration fee")?.amount).toBe(1000);
    expect(field(applyChatEdit(base, "fee badha ke 750 kar do").form, "Registration fee")?.amount).toBe(750);
  });
  it("smart fallback names fields and relevant examples, never claims success", () => {
    const r = applyChatEdit(base, "kuch magic kar do");
    expect(r.changed).toBe(false);
    expect(r.reply).toContain("koi change nahi kiya");
    expect(r.reply).toContain("Subjects");
    expect(r.reply).toContain("Physics jodo");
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

describe("Hindi spoken numbers, tiered pricing, create-in-chat & theme engine", () => {
  const farewellPrompt = "शोबित यूनिवर्सिटी में हमारे कॉलेज का फेयरवेल है, तो उसके लिए बच्चों के रजिस्ट्रेशन के लिए एक फॉर्म बनाना है और उसमें जो है हम सबसे 400 विद विदाउट हुडी और साढ़े 700 विद हुडी पेमेंट लेना है।";

  it("normalizes spoken Hindi fractions and Devanagari digits", () => {
    expect(normalizeHindiNumbers("साढ़े 700")).toBe("750");
    expect(normalizeHindiNumbers("साढ़े सात सौ")).toBe("750");
    expect(normalizeHindiNumbers("ढाई सौ aur डेढ़ हजार")).toBe("250 aur 1500");
    expect(normalizeHindiNumbers("सवा 500 aur पौने 400")).toBe("525 aur 375");
  });

  it("builds Shobhit University farewell form with tiered hoodie pricing & conditional size", () => {
    const { form } = generateFormFromPrompt(farewellPrompt);
    expect(form.title).toContain("Shobhit University");
    expect(form.title).toContain("Farewell");
    const pkg = form.fields.find((f) => f.optionPrices);
    expect(pkg?.options).toEqual(["Without Hoodie (₹400)", "With Hoodie (₹750)"]);
    expect(pkg?.optionPrices).toEqual({ "Without Hoodie (₹400)": 400, "With Hoodie (₹750)": 750 });
    const size = form.fields.find((f) => f.label === "Hoodie size");
    expect(size?.condition).toEqual({ fieldId: pkg!.id, equals: "With Hoodie (₹750)" });
    const pay = form.fields.find((f) => f.type === "payment");
    expect(pay?.priceFieldId).toBe(pkg!.id);
    expect(resolvePaymentAmount(form, { [pkg!.id]: "Without Hoodie (₹400)" })).toBe(400);
    expect(resolvePaymentAmount(form, { [pkg!.id]: "With Hoodie (₹750)" })).toBe(750);
    expect(validateFormSchema(form)).toEqual([]);
  });

  it("handles create-from-chat, capacity limits, and theme engine templates", () => {
    const base = generateFormFromPrompt("admission form with student name, class, parent mobile").form;
    const created = applyChatEdit(base, farewellPrompt);
    expect(created.changed).toBe(true);
    expect(created.created).toBe(true);
    expect(created.form.title).toContain("Shobhit University");
    expect(created.steps?.length).toBeGreaterThan(0);

    const capped = applyChatEdit(created.form, "limit to 120 seats");
    expect(capped.form.limit).toBe(120);

    const dark = applyChatEdit(capped.form, "apply Midnight Dark theme");
    expect(dark.form.style?.template).toBe("midnight");
    expect(dark.form.style?.surface).toBe("dark");
    const vars = formSurfaceVars(dark.form) as Record<string, string>;
    expect(vars["--ft-bg"]).toBe("#15171e");
  });

  it("handles B.Tech specialization and Hindi single-branch restriction without failing", () => {
    const { form: farewell } = generateFormFromPrompt("Shobhit University farewell registration 400 without hoodie and 750 with hoodie");
    const btech = applyChatEdit(farewell, "it's for btech only so no other branches");
    expect(btech.changed).toBe(true);
    const branchField = btech.form.fields.find((f) => f.label === "B.Tech branch");
    expect(branchField?.type).toBe("dropdown");
    expect(branchField?.options).toContain("B.Tech CSE");
    expect(branchField?.options).toContain("B.Tech ECE");

    const cseOnly = applyChatEdit(btech.form, "ये सिर्फ बीटेक कंप्यूटर साइंस के लिए ही है, तो कोई और ब्रांच या कोर्स नहीं है इसमें");
    expect(cseOnly.changed).toBe(true);
    expect(cseOnly.form.fields.some((f) => f.label === "B.Tech branch")).toBe(false);
    expect(cseOnly.form.style?.badge).toBe("B.Tech CSE");
    expect(validateFormSchema(cseOnly.form)).toEqual([]);
  });

  it("builds back-paper submission form with ₹2,000 per selected subject and handles 'har ek subject do hazar'", () => {
    const backPaperPrompt = "तो एक बैक सबमिशन फॉर्म बनाना है जिसको स्टूडेंट्स को शेयर करना है जिसमें वो अपनी सारी डिटेल डाल पाएं बैक पेपर के सबमिशन के लिए और एक सब्जेक्ट का चार्ज होगा 2,000 रुपए तो स्टूडेंट्स जितने भी सब्जेक्ट चाहें वो सेलेक्ट कर सकते हैं जिसके लिए वो बैक देना चाहें और सारी डिटेल्स डाल दें";
    const { form } = generateFormFromPrompt(backPaperPrompt);
    expect(form.title).toContain("Back Paper Submission");
    const subj = form.fields.find((f) => f.type === "checkboxes")!;
    const pay = form.fields.find((f) => f.type === "payment")!;
    expect(pay.amount).toBe(2000);
    expect(pay.priceFieldId).toBe(subj.id);
    expect(resolvePaymentAmount(form, { [subj.id]: subj.options![0] })).toBe(2000);
    expect(resolvePaymentAmount(form, { [subj.id]: `${subj.options![0]}, ${subj.options![1]}` })).toBe(4000);
    expect(resolvePaymentAmount(form, { [subj.id]: `${subj.options![0]}, ${subj.options![1]}, ${subj.options![2]}` })).toBe(6000);
    expect(validateFormSchema(form)).toEqual([]);

    // Corrective follow-up from screenshot: "Tumne ye nahi add kiya ki har ek subject do hazar rupaye ka hai"
    const base = generateFormFromPrompt("make a form with student name, email, mobile, subjects and ₹2000 fee").form;
    const baseSubj = base.fields.find((f) => f.type === "checkboxes")!;
    const fixed = applyChatEdit(base, "Tumne ye nahi add kiya ki har ek subject do hazar rupaye ka hai");
    expect(fixed.changed).toBe(true);
    const fixedPay = fixed.form.fields.find((f) => f.type === "payment")!;
    expect(fixedPay.amount).toBe(2000);
    expect(fixedPay.priceFieldId).toBe(baseSubj.id);
    expect(resolvePaymentAmount(fixed.form, { [baseSubj.id]: "Maths, Science" })).toBe(4000);
  });
});
