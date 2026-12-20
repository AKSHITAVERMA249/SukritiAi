declare global {
  interface Window {
    SaathiAndroid?: {
      memory():string;
      setMemory(value:string):void;
      memoryOpen():boolean;
      unlockMemory():void;
      pendingMemory():string;
      setPendingMemory(value:string):void;
      voice(enabled:boolean):void;
      voiceState():string;
      pendingAlert():string;
      medicine(active:boolean):void;
      talk():void;
      requestReport(dose:string):void;
      takeReport():string;
      ready(): void;
      leave(): void;
      enabled(): boolean;
      permissions(): void;
      test(seconds: number, label: string): boolean;
      daily(times: string): void;
      emergencyContacts(json: string): void;
      stop(): void;
    };
  }
}
export const android = window.SaathiAndroid;

export function syncDaily(medicines: {label:string; times:string[]}[]) {
  if (!android) return;
  const times: Record<string,string> = {};
  for (const med of medicines) {
    for (const time of med.times) {
      const labels = times[time] ? JSON.parse(times[time]!) as string[] : [];
      if (!labels.includes(med.label)) labels.push(med.label);
      times[time] = JSON.stringify(labels);
    }
  }
  android.daily(JSON.stringify(times));
}

export function alarmMedicines(label: string): string[] {
  try {
    const parsed: unknown = JSON.parse(label);
    if (Array.isArray(parsed)) {
      const labels = parsed.filter((value): value is string => typeof value === "string" && !!value.trim());
      if (labels.length) return labels;
    }
  } catch { /* Test alarms and older schedules store one plain label. */ }
  return label.split(" + ").map(value => value.trim()).filter(Boolean);
}

export function syncEmergencyContacts(contacts: object[]) {
  android?.emergencyContacts(JSON.stringify(contacts));
}
