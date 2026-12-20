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
      stop(): void;
    };
  }
}
export const android = window.SaathiAndroid;

export function syncDaily(medicines: {label:string; times:string[]}[]) {
  if (!android) return;
  const times: Record<string,string> = {};
  for (const med of medicines) {
    for (const time of med.times) times[time] = [times[time],med.label].filter(Boolean).join(" + ");
  }
  android.daily(JSON.stringify(times));
}
