import type { Locale, Severity, VerificationResult } from "../types.js";

export interface LLMRequest {
  systemPrompt: string;
  userMessage: string;
  locale: Locale;
  timeoutMs?: number;
}

export interface LLMResponse {
  text: string;
  provider: string;
  mock: boolean;
}

export interface LLMAdapter {
  generate(request: LLMRequest): Promise<LLMResponse>;
}

export interface VisionRequest {
  dueMedicineId: string;
  expectedCount: number;
  referencePhotoUrls: string[];
  redactedFrameUrls: string[];
  timeoutMs?: number;
}

export interface VisionAdapter {
  verifyMedicine(request: VisionRequest): Promise<VerificationResult>;
}

export interface SttTtsAdapter {
  transcribe(audioBytes: Uint8Array, locale: Locale): Promise<{ text: string; locale: Locale }>;
  synthesize(text: string, locale: Locale): Promise<{ audioBytes: Uint8Array; mimeType: string }>;
}

export type MessageChannel = "whatsapp" | "sms" | "call";

export interface OutboundMessage {
  channel: MessageChannel;
  to: string;
  templateId: string;
  body: string;
  severity: Severity;
  idempotencyKey: string;
}

export interface DeliveryReceipt {
  messageId: string;
  channel: MessageChannel;
  status: "sent" | "delivered" | "failed";
  idempotencyKey: string;
}

export interface MessagingAdapter {
  send(message: OutboundMessage): Promise<DeliveryReceipt>;
}

export interface PushPayload {
  targetUserId: string;
  title: string;
  body: string;
  severity: Severity;
  idempotencyKey: string;
  data?: Record<string, string>;
}

export interface PushAdapter {
  send(payload: PushPayload): Promise<{ pushId: string; status: "sent" | "failed" }>;
}
