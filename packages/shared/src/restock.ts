import type { MedicineCriticality } from "./database.types.js";

/** Restock math & alerts (SPEC §6.4, R-6.13..R-6.16). */
export const CRITICAL_LEAD_DAYS = 10;
export const DEFAULT_LEAD_DAYS = 7;
export const EXPIRY_ALERT_DAYS = 14;
export const RESTOCK_SECONDARY_AFTER_DAYS = 2;

export interface StockState {
  medicineId: string;
  elderId: string;
  unitsRemaining: number;
  unitsPerDay: number;
  criticality: MedicineCriticality;
  leadDays?: number;
  expiryDateIso?: string | null; // YYYY-MM-DD
  unackedAlertDays?: number;
}

export interface RestockEvaluation {
  daysLeft: number;
  runoutDateIso: string;
  needsRestockAlert: boolean;
  needsExpiryAlert: boolean;
  escalateToSecondary: boolean;
  dailyAlertKey: string | null;
}

export function decrementStockOnTaken(unitsRemaining: number, doseUnits: number): number {
  return Math.max(0, Number((unitsRemaining - doseUnits).toFixed(2)));
}

export function logStockPurchase(unitsRemaining: number, quantityAdded: number): number {
  if (quantityAdded <= 0) {
    throw new Error("Purchase quantity must be positive");
  }
  return Number((unitsRemaining + quantityAdded).toFixed(2));
}

export function evaluateRestock(stock: StockState, todayUtc: Date): RestockEvaluation {
  const lead = stock.leadDays ?? (stock.criticality === "critical" ? CRITICAL_LEAD_DAYS : DEFAULT_LEAD_DAYS);
  const daysLeft =
    stock.unitsPerDay > 0 ? Math.floor((stock.unitsRemaining / stock.unitsPerDay) * 100) / 100 : Infinity;

  const runoutMs = Number.isFinite(daysLeft)
    ? todayUtc.getTime() + Math.floor(daysLeft) * 86_400_000
    : todayUtc.getTime();
  const runoutDateIso = new Date(runoutMs).toISOString().slice(0, 10);
  const todayIso = todayUtc.toISOString().slice(0, 10);

  const needsRestockAlert = Number.isFinite(daysLeft) && daysLeft <= lead;
  const escalateToSecondary = needsRestockAlert && (stock.unackedAlertDays ?? 0) >= RESTOCK_SECONDARY_AFTER_DAYS;

  let needsExpiryAlert = false;
  if (stock.expiryDateIso) {
    const expMs = Date.parse(`${stock.expiryDateIso}T00:00:00.000Z`);
    const diffDays = (expMs - todayUtc.getTime()) / 86_400_000;
    needsExpiryAlert = diffDays <= EXPIRY_ALERT_DAYS;
  }

  return {
    daysLeft,
    runoutDateIso,
    needsRestockAlert,
    needsExpiryAlert,
    escalateToSecondary,
    dailyAlertKey: needsRestockAlert ? `${stock.elderId}:restock:${stock.medicineId}:${todayIso}` : null
  };
}
