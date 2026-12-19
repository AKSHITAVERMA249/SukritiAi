import { describe, expect, it } from "vitest";
import {
  MockLLMAdapter,
  MockMessagingAdapter,
  MockPushAdapter,
  MockSttTtsAdapter,
  MockVisionAdapter
} from "../adapters/mocks.js";
import { VerificationResultSchema } from "../types.js";
import { loadPublicWebConfig } from "../config.js";

describe("Mock adapters", () => {
  it("MockLLMAdapter returns Hindi/Hinglish reply and records calls", async () => {
    const llm = new MockLLMAdapter();
    const res = await llm.generate({
      systemPrompt: "sys",
      userMessage: "namaste",
      locale: "hi"
    });
    expect(res.mock).toBe(true);
    expect(res.provider).toBe("mock-llm");
    expect(llm.calls).toHaveLength(1);
  });

  it("MockVisionAdapter conforms to SPEC R-6.7 schema", async () => {
    const vision = new MockVisionAdapter();
    const dueId = "11111111-1111-4111-8111-111111111111";
    const result = await vision.verifyMedicine({
      dueMedicineId: dueId,
      expectedCount: 1,
      referencePhotoUrls: [],
      redactedFrameUrls: []
    });
    const parsed = VerificationResultSchema.parse(result);
    expect(parsed.decision).toBe("verified");
    expect(parsed.medicine_match.medicine_id).toBe(dueId);
  });

  it("MockSttTtsAdapter supports transcribe and synthesize", async () => {
    const stt = new MockSttTtsAdapter();
    const tr = await stt.transcribe(new Uint8Array([1, 2, 3]), "hi");
    expect(tr.text.length).toBeGreaterThan(0);
    const syn = await stt.synthesize("Amma, dawai le lo", "hi");
    expect(syn.mimeType).toBe("audio/mpeg");
    expect(syn.audioBytes.length).toBeGreaterThan(0);
  });

  it("MockMessagingAdapter deduplicates by idempotencyKey", async () => {
    const msg = new MockMessagingAdapter();
    const payload = {
      channel: "whatsapp" as const,
      to: "+919999999999",
      templateId: "alert_s3",
      body: "Test alert",
      severity: "S3" as const,
      idempotencyKey: "alert-1-step-1"
    };
    const r1 = await msg.send(payload);
    const r2 = await msg.send(payload);
    expect(r1.messageId).toBe(r2.messageId);
    expect(msg.sent).toHaveLength(1);
  });

  it("MockPushAdapter deduplicates by idempotencyKey", async () => {
    const push = new MockPushAdapter();
    const payload = {
      targetUserId: "u-1",
      title: "Reminder",
      body: "Dawai ka time",
      severity: "S2" as const,
      idempotencyKey: "push-1"
    };
    const p1 = await push.send(payload);
    const p2 = await push.send(payload);
    expect(p1.pushId).toBe(p2.pushId);
    expect(push.sent).toHaveLength(1);
  });

  it("loadPublicWebConfig defaults to safe mock/demo mode", () => {
    const cfg = loadPublicWebConfig({});
    expect(cfg.demo).toBe(true);
    expect(cfg.timezone).toBe("Asia/Kolkata");
    expect(cfg.adapters.llm).toBe("mock");
  });
});
