# FormBanao field notes · 17 December 2026

## Who this is for

A coaching coordinator collecting enquiries from families, an organiser taking registrations for a workshop, and a respondent switching away from a form on a phone. The product already combines an English/Hinglish builder, INR checkout simulation and a spreadsheet view. The question was where those workflows fail in practice.

I searched Reddit for Indian coaching admissions, WhatsApp follow-ups, UPI reconciliation and multi-person RSVPs. I compared those accounts with Google Docs and Drive support threads and Typeform community discussions about missing responses, interruption and shared devices. Quora blocked direct access. I excluded unrelated search snippets and counted cross-posts once. These are qualitative signals from a self-selected sample. They cannot establish frequency, willingness to pay or the impact of a design. The stories below are my interpretation, with observable checks for this browser-local release.

## 1 · Avoid overbooking (high priority)

A [group registration request](https://www.reddit.com/r/GoogleForms/comments/1meqnny) describes a single booking for multiple people against a fixed venue limit. A [second organiser](https://www.reddit.com/r/GoogleForms/comments/1gziz34) hit an unexpected paid add-on. A [craft fair organiser](https://support.google.com/docs/thread/219456582/how-to-limit-the-number-of-respondents-due-to-limited-space-availability-at-the-event-venue?hl=en) has the same physical constraint. A [temporary closure request](https://support.google.com/drive/thread/480044687/how-do-i-temporarily-turn-off-link-to-registration-form?hl=en) calls for a reversible pause.

**Story** As an organiser I can pause intake and set a limit by entry or by a numeric quantity field, so a group cannot book more places than remain.

**Check** With two seats taken out of three, show one left, reject zero, fractions and two more before checkout, accept one, then show a full state. Recheck when payment completes. A pause leaves the URL and existing entries intact. A draft cannot accept public submissions. Count stored registrations even after a refund until removed. The fee remains per submission. Global inventory requires server transactions.

## 2 · Find the right lead and payment (high priority)

An [institute operator](https://www.reddit.com/r/IndiaBusiness/comments/1vv7pnj/built_an_internal_crm_for_my_training_institute/) describes switching between WhatsApp and Excel to follow up. A [tutor's household](https://www.reddit.com/r/SideProject/comments/1rvjhc3/i_built_a_complete_coaching_center_management_app/) also describes scattered records. A [Delhi tournament account](https://www.reddit.com/r/buildinpublic/comments/1waowmm/i_built_a_form_builder_because_google_forms_cant/) describes matching screenshots against registrations. These posts promote products, so treat this as a hypothesis. Avoid inferring demand for a full CRM.

**Story** As a coordinator I can look up an enquiry using a note or payment reference, see who paid and find new enquiries without comparing two exports.

**Check** Search answers, notes, response, order and payment IDs. Combine with status, sort, clear empty results and open a paid entry from the ledger. A failed payment has no submitted response. Refunds change the displayed state. Mark checkout and ledger as simulated.

## 3 · Know where a response went (high priority)

[One Google user](https://support.google.com/docs/thread/337602079/can-t-see-form-responses-in-sheet?hl=en) sees replies inside Forms but no corresponding sheet rows. [Another](https://support.google.com/docs/thread/246352748/form-responses-are-not-appearing-on-linked-form?hl=en) reports a stop during collection despite receipts. These reports establish confusion about delivery, not its cause.

**Story** As an owner I can distinguish a local record from a confirmed append and retry a failed delivery.

**Check** Save locally first. Both submission surfaces use one flow. Show preview, pending, failed and confirmed outcomes accurately. Send columns in header order, keep payment jobs separate, and never report a failed HTTP response as a successful link. Retain a fallback export. Warn before retrying an ambiguous result. No claim of continuous two-way sync.

## 4 · Finish after an interruption (medium priority)

[Typeform respondents need to resume](https://community.typeform.com/build-your-typeform-7/keep-form-progress-based-on-responseid-16832?postid=69633), while [another creator wants saving disabled](https://community.typeform.com/build-your-typeform-7/how-to-disable-the-save-and-return-to-form-later-for-a-specific-survey-3297). Recovery and shared-device privacy pull in different directions.

**Story** As a respondent I can choose to keep my answers through a refresh and clear them before another person uses this tab.

**Check** Opt in to same-tab recovery, discard on request or success, exclude files, consent and hidden answers. Show progress and send keyboard focus to the first invalid answer per [W3C form guidance](https://www.w3.org/WAI/tutorials/forms/notifications/). Cross-device recovery would need an identity and retention policy.

## Validation plan

Test the four tasks with two coordinators, two event organisers and mobile respondents in English and Hinglish. Record completion, wrong-form edits, time to reconcile a payment and whether anyone misreads a mock link as public. Ask respondents what survives refresh before they try it. No interviews, conversion lift or production analytics are claimed here.

## Interface references

[Dashboard shell](https://21st.dev/@isaiahbjork/components/app-dashboard-shell) informed the navigation grouping and [prompt box](https://21st.dev/@johuniq/components/ai-prompt-box) the keyboard and action placement. The components are built for this app. DM Sans is served locally, Lucide supplies consistent controls, and Motion handles view transitions with a reduced-motion alternative.

## 5 · Tiered pricing, AI copilot animations & form theme engine (18 December 2026)

To support college fests, farewells and coaching add-ons (for example, collecting ₹400 without a hoodie and ₹750 with a hoodie), we reviewed Reddit discussions across `r/SaaS`, `r/nocode`, `r/SideProject` and `r/web_design` comparing Tally, Typeform, Fillout and Google Forms:

1. **Tiered pricing & conditional add-ons:** Event organisers on Reddit favour Tally's calculation-backed radio/checkbox tiers feeding one checkout block over duplicating payment links, while noting option-specific follow-ups (such as hoodie size shown only when a hoodie tier is chosen) keep forms uncluttered. FormBanao models this via `optionPrices` on choice fields, conditional visibility (`condition`), and `priceFieldId` on the single Razorpay `payment` field (`resolvePaymentAmount`).
2. **Spoken Hindi / Hinglish voice-typing numbers:** Indian voice-to-text queries frequently transcribe spoken fractions like `साढ़े सात सौ` as `साढ़े 700` (meaning 750) alongside `डेढ़` (1.5×) and `ढाई` (2.5×) plus STT restarts (`विद विदाउट हुडी`). `normalizeHindiNumbers` resolves Devanagari digits and spoken scale fractions before tier extraction, and `applyChatEdit` recognises full-form creation intent inside Builder chat (`action: "create"`).
3. **Real-time AI canvas simulation:** Community feedback on AI form builders emphasizes that chat-only demos fall short unless users see fields enter/update smoothly on the live canvas and can immediately override every property manually. FormBanao combines live multi-phase status feedback, staggered Motion layout/highlight transitions (`useReducedMotion`-safe), and full manual editing in `FieldInspector`.
4. **Form Theme Engine:** Following Tally and Fillout's separation of workspace chrome from respondent form styling, `ThemeEditor` provides 6 curated templates (`classic`, `fest`, `editorial`, `minimal`, `pastel`, `midnight`) with customizable accent colour, surface mode, typography, corner radius, header style and org badge while keeping the FormBanao workspace strictly in `DESIGN.md` burnt orange and warm paper.
5. **Grounded Niche RAG & Schema Self-Repair (anti-hallucination):** Research on grounded RAG + structured JSON schemas for AI form builders shows that ungrounded LLMs invent invalid options or violate schema rules (for instance, returning a 1-option dropdown when a user says *"only for B.Tech CSE, no other branch"*, which fails `>= 2` option validation and drops to fallback). `src/lib/nicheRag.ts` retrieves verified Indian niche packs (AICTE B.Tech branches, JEE/NEET/CUET/UPSC exam lists, Indian school boards, event/coaching/clinic fields, and Hindi/Hinglish restriction rules) and injects them into both `geminiAgent` and `agent.ts`, backed by a single-hop self-repair retry and 429/503 transient retry in `callGeminiEdit`.
6. **Bilingual Voice Typing (English, Hindi & Hinglish):** Developer discussions across `r/speechtech`, `r/LocalLLM` and Chromium/StackOverflow threads show two concrete failure modes for Indian voice input: (a) browser `webkitSpeechRecognition` forces `hi-IN` English loanwords into broken Devanagari or drops Hindi in `en-IN`, and Android Chrome `continuous=true` causes looping/duplicate transcripts; (b) base Whisper models hallucinate during silence or force Hinglish into Devanagari unless fine-tuned. FormBanao uses a single dropdown-free mic control (`VoiceMicButton` + `/api/ai/transcribe`) with Web Audio `AnalyserNode` live waveform feedback, automatic silence detection (VAD ~1.7s pause → auto-transcribe & auto-send), and 16 kHz mono WAV capture routed through Gemini multimodal audio (`inlineData`) → OpenRouter (`input_audio`) for automatic English/Hindi/Hinglish detection, with browser `SpeechRecognition` fallback (including Android deduplication) when no server keys exist.
