import type { VerificationResult } from "../types.js";
import type {
  DeliveryReceipt,
  LLMAdapter,
  LLMRequest,
  LLMResponse,
  MessagingAdapter,
  OutboundMessage,
  PushAdapter,
  PushPayload,
  SttTtsAdapter,
  VisionAdapter,
  VisionRequest
} from "./interfaces.js";

export class MockLLMAdapter implements LLMAdapter {
  public readonly calls: LLMRequest[] = [];

  async generate(request: LLMRequest): Promise<LLMResponse> {
    this.calls.push(request);
    const reply =
      request.locale === "en"
        ? "I am here with you. Please let me know if you need help."
        : "Main aapke saath hoon. Koi bhi zaroorat ho to batayiye.";
    return { text: reply, provider: "mock-llm", mock: true };
  }
}

export class MockVisionAdapter implements VisionAdapter {
  private nextResult: VerificationResult | null = null;

  setNextResult(result: VerificationResult): void {
    this.nextResult = result;
  }

  async verifyMedicine(request: VisionRequest): Promise<VerificationResult> {
    if (this.nextResult) {
      return this.nextResult;
    }
    return {
      identity: { result: "not_checked", similarity: null, liveness: null },
      medicine_match: { medicine_id: request.dueMedicineId, confidence: 0.92 },
      dose_count: {
        observed: request.expectedCount,
        expected: request.expectedCount,
        confidence: 0.9
      },
      ingestion_observed: { value: true, confidence: 0.85 },
      overall_confidence: 0.89,
      decision: "verified",
      reasons: ["mock_verified"]
    };
  }
}

export class MockSttTtsAdapter implements SttTtsAdapter {
  async transcribe(
    _audioBytes: Uint8Array,
    locale: "hi" | "hinglish" | "en"
  ): Promise<{ text: string; locale: "hi" | "hinglish" | "en" }> {
    return {
      text: locale === "en" ? "I took my medicine" : "Maine dawai le li hai",
      locale
    };
  }

  async synthesize(
    text: string,
    _locale: "hi" | "hinglish" | "en"
  ): Promise<{ audioBytes: Uint8Array; mimeType: string }> {
    return {
      audioBytes: new TextEncoder().encode(`MOCK_AUDIO:${text}`),
      mimeType: "audio/mpeg"
    };
  }
}

export class MockMessagingAdapter implements MessagingAdapter {
  public readonly sent: OutboundMessage[] = [];
  private readonly receipts = new Map<string, DeliveryReceipt>();

  async send(message: OutboundMessage): Promise<DeliveryReceipt> {
    const existing = this.receipts.get(message.idempotencyKey);
    if (existing) {
      return existing;
    }
    this.sent.push(message);
    const receipt: DeliveryReceipt = {
      messageId: `mock-msg-${this.sent.length}`,
      channel: message.channel,
      status: "delivered",
      idempotencyKey: message.idempotencyKey
    };
    this.receipts.set(message.idempotencyKey, receipt);
    return receipt;
  }
}

export class MockPushAdapter implements PushAdapter {
  public readonly sent: PushPayload[] = [];
  private readonly seenKeys = new Map<string, string>();

  async send(payload: PushPayload): Promise<{ pushId: string; status: "sent" | "failed" }> {
    const existing = this.seenKeys.get(payload.idempotencyKey);
    if (existing) {
      return { pushId: existing, status: "sent" };
    }
    this.sent.push(payload);
    const pushId = `mock-push-${this.sent.length}`;
    this.seenKeys.set(payload.idempotencyKey, pushId);
    return { pushId, status: "sent" };
  }
}
