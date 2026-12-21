import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react";
import {
  InviteMemberSchema,
  SystemClock,
  buildMemberAuditEntry,
  canManageMembers,
  type AuditLogDraft,
  type Clock,
  type DeviceSessionRecord,
  type GuardianMember,
  type GuardianRole,
  type InviteMemberInput
} from "@smriti/shared";
import type { User } from "@supabase/supabase-js";
import { getSupabaseClient } from "../lib/supabase";

const STORAGE_KEY = "smriti_auth_state_v1";
const DEMO_ELDER_ID = "20000000-0000-0000-0000-000000000001";
const DEFAULT_PAIR_TOKEN = "demo-dadi-device-token";

interface StoredAuthState {
  currentUserId: string | null;
  activeDeviceSessionId: string | null;
  members: GuardianMember[];
  deviceSessions: DeviceSessionRecord[];
  auditLog: AuditLogDraft[];
}

function makeInitialState(clock: Clock): StoredAuthState {
  const ts = clock.nowIsoUtc();
  return {
    currentUserId: "user-owner",
    activeDeviceSessionId: "dev-demo-1",
    members: [
      {
        id: "mem-owner",
        elderId: DEMO_ELDER_ID,
        userId: "user-owner",
        fullName: "Akshita Verma",
        emailOrPhone: "akshita@example.com",
        relation: "Daughter (Owner)",
        role: "owner",
        escalationOrder: 1,
        createdAt: ts
      },
      {
        id: "mem-secondary",
        elderId: DEMO_ELDER_ID,
        userId: "user-secondary",
        fullName: "Prince Goswami",
        emailOrPhone: "+919876543210",
        relation: "Son",
        role: "secondary",
        escalationOrder: 2,
        createdAt: ts
      },
      {
        id: "mem-viewer",
        elderId: DEMO_ELDER_ID,
        userId: "user-viewer",
        fullName: "Shriya Singh",
        emailOrPhone: "shriya@example.com",
        relation: "Relative",
        role: "viewer",
        escalationOrder: 3,
        createdAt: ts
      }
    ],
    deviceSessions: [
      {
        id: "dev-demo-1",
        elderId: DEMO_ELDER_ID,
        deviceLabel: "Dadi's Android Phone",
        pairingToken: DEFAULT_PAIR_TOKEN,
        createdBy: "user-owner",
        createdAt: ts,
        revokedAt: null
      }
    ],
    auditLog: []
  };
}

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rand}`;
}

export interface AuthContextValue {
  elderId: string;
  demoMode: boolean;
  liveMode: boolean;
  authReady: boolean;
  refreshLiveMembership: () => Promise<void>;
  currentUser: GuardianMember | null;
  currentRole: GuardianRole | null;
  activeDeviceSession: DeviceSessionRecord | null;
  members: GuardianMember[];
  deviceSessions: DeviceSessionRecord[];
  auditLog: AuditLogDraft[];
  requestOtp: (emailOrPhone: string) => { sent: boolean; demoCode: string };
  verifyOtp: (emailOrPhone: string, code: string) => { ok: boolean; error?: string };
  switchDemoUser: (userId: string) => void;
  enterDemoMode: () => void;
  signOutGuardian: () => void;
  inviteMember: (input: InviteMemberInput) => { ok: boolean; error?: string };
  updateMemberRole: (
    memberId: string,
    role: GuardianRole,
    escalationOrder: number
  ) => { ok: boolean; error?: string };
  removeMember: (memberId: string) => { ok: boolean; error?: string };
  createDeviceSession: (deviceLabel: string) => { ok: boolean; session?: DeviceSessionRecord; error?: string };
  revokeDeviceSession: (sessionId: string) => { ok: boolean; error?: string };
  pairElderDevice: (token: string) => { ok: boolean; error?: string };
}

const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children: ReactNode;
  clock?: Clock;
  initialUserId?: string | null;
  initialDeviceSessionId?: string | null;
  persist?: boolean;
}

export function AuthProvider({
  children,
  clock = new SystemClock(),
  initialUserId,
  initialDeviceSessionId,
  persist = true
}: AuthProviderProps) {
  const supabase = getSupabaseClient();
  const [demoOverride, setDemoOverride] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try { return Boolean(window.localStorage.getItem("sukriti.rehearsing")); } catch { return false; }
  });
  const liveMode = Boolean(supabase) && !demoOverride;
  const [state, setState] = useState<StoredAuthState>(() => {
    const fallback = makeInitialState(clock);
    if (persist && typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<StoredAuthState>;
          if (Array.isArray(parsed.members) && Array.isArray(parsed.deviceSessions)) {
            return {
              currentUserId:
                initialUserId !== undefined ? initialUserId : (parsed.currentUserId ?? null),
              activeDeviceSessionId:
                initialDeviceSessionId !== undefined
                  ? initialDeviceSessionId
                  : (parsed.activeDeviceSessionId ?? null),
              members: parsed.members,
              deviceSessions: parsed.deviceSessions,
              auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : []
            };
          }
        }
      } catch {
        // Fall back to fresh demo state on corrupted storage
      }
    }
    return {
      ...fallback,
      currentUserId: initialUserId !== undefined ? initialUserId : liveMode ? null : fallback.currentUserId,
      activeDeviceSessionId:
        initialDeviceSessionId !== undefined
          ? initialDeviceSessionId
          : fallback.activeDeviceSessionId
    };
  });

  const [liveAuthUser, setLiveAuthUser] = useState<User | null>(null);
  const [liveMember, setLiveMember] = useState<GuardianMember | null>(null);
  const [liveElderId, setLiveElderId] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(!liveMode);
  const [pairedDevice, setPairedDevice] = useState<DeviceSessionRecord | null>(() => {
    if (typeof window === "undefined") return null;
    try { return JSON.parse(localStorage.getItem("sukriti.paired_device.v1") ?? "null") as DeviceSessionRecord | null; }
    catch { return null; }
  });

  useEffect(() => {
    const onRehearsal = () => {
      try {
        const active = Boolean(window.localStorage.getItem("sukriti.rehearsing"));
        setDemoOverride(active);
        if (active) setAuthReady(true);
      } catch {
        // ignore
      }
    };
    window.addEventListener("rehearsal", onRehearsal);
    window.addEventListener("storage", onRehearsal);
    return () => {
      window.removeEventListener("rehearsal", onRehearsal);
      window.removeEventListener("storage", onRehearsal);
    };
  }, []);

  const refreshLiveMembership = useCallback(async () => {
    if (!supabase) return;
    const { data: { user } } = await supabase.auth.getUser();
    setLiveAuthUser(user);
    if (!user) {
      setLiveMember(null);
      setLiveElderId(null);
      setAuthReady(true);
      return;
    }
    const { data } = await supabase
      .from("elder_guardians")
      .select("id, elder_id, role, relation, escalation_order, created_at, elders(display_name)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    const row = data as unknown as {
      id: string; elder_id: string; role: GuardianRole; relation: string | null;
      escalation_order: number; created_at: string; elders?: { display_name?: string } | null;
    } | null;
    if (row) {
      const profile = await supabase.from("profiles").select("full_name, email, phone").eq("user_id", user.id).maybeSingle();
      const p = profile.data as { full_name?: string; email?: string | null; phone?: string | null } | null;
      setLiveMember({
        id: row.id, elderId: row.elder_id, userId: user.id,
        fullName: p?.full_name || user.user_metadata.full_name || user.email || "Guardian",
        emailOrPhone: p?.email || p?.phone || user.email || user.phone || "",
        relation: row.relation || "Guardian", role: row.role,
        escalationOrder: row.escalation_order, createdAt: row.created_at
      });
      setLiveElderId(row.elder_id);
    } else {
      setLiveMember(null);
      setLiveElderId(null);
    }
    setAuthReady(true);
  }, [supabase]);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void refreshLiveMembership().then(() => { if (active) setAuthReady(true); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => {
      setAuthReady(false);
      queueMicrotask(() => { if (active) void refreshLiveMembership(); });
    });
    const paired = () => {
      try { setPairedDevice(JSON.parse(localStorage.getItem("sukriti.paired_device.v1") ?? "null") as DeviceSessionRecord | null); }
      catch { setPairedDevice(null); }
    };
    window.addEventListener("devicePaired", paired);
    if (pairedDevice?.pairingToken) {
      void supabase.rpc("get_elder_device_setup", { p_device_token: pairedDevice.pairingToken })
        .then(({ data, error }) => {
          if (!active) return;
          const result = data as { elder_id?: string; device_session_id?: string } | null;
          if (error || !result?.elder_id || result.elder_id !== pairedDevice.elderId) {
            localStorage.removeItem("sukriti.paired_device.v1");
            setPairedDevice(null);
          }
        });
    }
    return () => { active = false; subscription.unsubscribe(); window.removeEventListener("devicePaired", paired); };
  }, [pairedDevice, refreshLiveMembership, supabase]);

  const [pendingOtp, setPendingOtp] = useState<{ contact: string; code: string } | null>(null);

  // Persist & broadcast session changes so removed guardians lose access immediately across tabs
  const commit = useCallback(
    (updater: (prev: StoredAuthState) => StoredAuthState) => {
      setState((prev) => {
        const next = updater(prev);
        if (persist && typeof window !== "undefined") {
          try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
            if (typeof BroadcastChannel !== "undefined") {
              const ch = new BroadcastChannel("smriti-auth");
              ch.postMessage({ type: "state_updated", ts: clock.nowIsoUtc() });
              ch.close();
            }
          } catch {
            // ignore storage errors
          }
        }
        return next;
      });
    },
    [clock, persist]
  );

  useEffect(() => {
    if (!persist || typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
      return;
    }
    const ch = new BroadcastChannel("smriti-auth");
    ch.onmessage = () => {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as StoredAuthState;
          setState(parsed);
        }
      } catch {
        // ignore
      }
    };
    return () => ch.close();
  }, [persist]);

  const currentUser = useMemo<GuardianMember | null>(
    () => {
      if (!liveMode) return state.members.find((m) => m.userId === state.currentUserId) ?? null;
      if (!liveAuthUser) return null;
      if (liveMember) return liveMember;
      return {
        id: `member-${liveAuthUser.id}`, elderId: "", userId: liveAuthUser.id,
        fullName: liveAuthUser.user_metadata.full_name || liveAuthUser.email || "Guardian",
        emailOrPhone: liveAuthUser.email || liveAuthUser.phone || "",
        relation: "Owner", role: "owner", escalationOrder: 1,
        createdAt: liveAuthUser.created_at
      };
    },
    [liveAuthUser, liveMember, liveMode, state.members, state.currentUserId]
  );

  const currentRole = currentUser?.role ?? null;

  const activeDeviceSession = useMemo<DeviceSessionRecord | null>(
    () => {
      if (liveMode) return !liveAuthUser ? pairedDevice : null;
      return state.deviceSessions.find(
        (s) => s.id === state.activeDeviceSessionId && s.revokedAt === null
      ) ?? null;
    },
    [liveAuthUser, liveMode, pairedDevice, state.deviceSessions, state.activeDeviceSessionId]
  );

  const requestOtp = useCallback((emailOrPhone: string) => {
    const clean = emailOrPhone.trim().toLowerCase();
    const demoCode = "123456";
    setPendingOtp({ contact: clean, code: demoCode });
    return { sent: true, demoCode };
  }, []);

  const verifyOtp = useCallback(
    (emailOrPhone: string, code: string) => {
      const clean = emailOrPhone.trim().toLowerCase();
      if (!pendingOtp || pendingOtp.contact !== clean || code.trim() !== pendingOtp.code) {
        return { ok: false, error: "Invalid OTP code. In demo mode, use 123456." };
      }
      const member = state.members.find((m) => m.emailOrPhone.toLowerCase() === clean);
      if (!member) {
        return { ok: false, error: "No guardian account matches this email or phone." };
      }
      setPendingOtp(null);
      commit((prev) => ({ ...prev, currentUserId: member.userId }));
      return { ok: true };
    },
    [commit, pendingOtp, state.members]
  );

  const switchDemoUser = useCallback(
    (userId: string) => {
      commit((prev) => ({
        ...prev,
        currentUserId: prev.members.some((m) => m.userId === userId) ? userId : null
      }));
    },
    [commit]
  );

  const enterDemoMode = useCallback(() => {
    try { window.localStorage.setItem("sukriti.rehearsing", "yes"); } catch { /* ignore */ }
    setDemoOverride(true);
    setAuthReady(true);
    window.dispatchEvent(new Event("rehearsal"));
    commit((prev) => ({
      ...prev,
      currentUserId: prev.members[0]?.userId ?? "user-owner"
    }));
  }, [commit]);

  const signOutGuardian = useCallback(() => {
    try { window.localStorage.removeItem("sukriti.rehearsing"); } catch { /* ignore */ }
    setDemoOverride(false);
    if (supabase) {
      void supabase.auth.signOut();
      return;
    }
    commit((prev) => ({ ...prev, currentUserId: null }));
  }, [commit, supabase]);

  const inviteMember = useCallback(
    (input: InviteMemberInput) => {
      if (!currentUser || !canManageMembers(currentRole)) {
        return { ok: false, error: "Only the owner can invite guardians." };
      }
      const parsed = InviteMemberSchema.safeParse(input);
      if (!parsed.success) {
        return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid invite details." };
      }
      const exists = state.members.some(
        (m) => m.emailOrPhone.toLowerCase() === parsed.data.emailOrPhone.toLowerCase()
      );
      if (exists) {
        return { ok: false, error: "This guardian is already a member." };
      }
      const ts = clock.nowIsoUtc();
      const newMember: GuardianMember = {
        id: generateId("mem"),
        elderId: DEMO_ELDER_ID,
        userId: generateId("user"),
        fullName: parsed.data.fullName,
        emailOrPhone: parsed.data.emailOrPhone,
        relation: parsed.data.relation,
        role: parsed.data.role,
        escalationOrder: parsed.data.escalationOrder,
        createdAt: ts
      };
      const audit = buildMemberAuditEntry({
        id: generateId("aud"),
        elderId: DEMO_ELDER_ID,
        actorUserId: currentUser.userId,
        action: "member_invited",
        resourceType: "elder_guardians",
        resourceId: newMember.id,
        metadata: {
          role: newMember.role,
          escalationOrder: newMember.escalationOrder
        },
        ts
      });
      commit((prev) => ({
        ...prev,
        members: [...prev.members, newMember],
        auditLog: [audit, ...prev.auditLog]
      }));
      return { ok: true };
    },
    [clock, commit, currentRole, currentUser, state.members]
  );

  const updateMemberRole = useCallback(
    (memberId: string, role: GuardianRole, escalationOrder: number) => {
      if (!currentUser || !canManageMembers(currentRole)) {
        return { ok: false, error: "Only the owner can update roles." };
      }
      const target = state.members.find((m) => m.id === memberId);
      if (!target) {
        return { ok: false, error: "Guardian not found." };
      }
      const ts = clock.nowIsoUtc();
      const audit = buildMemberAuditEntry({
        id: generateId("aud"),
        elderId: DEMO_ELDER_ID,
        actorUserId: currentUser.userId,
        action: "member_role_updated",
        resourceType: "elder_guardians",
        resourceId: memberId,
        metadata: { previousRole: target.role, nextRole: role, escalationOrder },
        ts
      });
      commit((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === memberId ? { ...m, role, escalationOrder } : m
        ),
        auditLog: [audit, ...prev.auditLog]
      }));
      return { ok: true };
    },
    [clock, commit, currentRole, currentUser, state.members]
  );

  const removeMember = useCallback(
    (memberId: string) => {
      if (!currentUser || !canManageMembers(currentRole)) {
        return { ok: false, error: "Only the owner can remove guardians." };
      }
      const target = state.members.find((m) => m.id === memberId);
      if (!target) {
        return { ok: false, error: "Guardian not found." };
      }
      if (target.role === "owner") {
        return { ok: false, error: "Cannot remove the primary owner." };
      }
      const ts = clock.nowIsoUtc();
      const audit = buildMemberAuditEntry({
        id: generateId("aud"),
        elderId: DEMO_ELDER_ID,
        actorUserId: currentUser.userId,
        action: "member_removed",
        resourceType: "elder_guardians",
        resourceId: memberId,
        metadata: { removedRole: target.role },
        ts
      });
      commit((prev) => ({
        ...prev,
        members: prev.members.filter((m) => m.id !== memberId),
        // Immediate session revocation if the removed user is active
        currentUserId: prev.currentUserId === target.userId ? null : prev.currentUserId,
        auditLog: [audit, ...prev.auditLog]
      }));
      return { ok: true };
    },
    [clock, commit, currentRole, currentUser, state.members]
  );

  const createDeviceSession = useCallback(
    (deviceLabel: string) => {
      if (!currentUser || !canManageMembers(currentRole)) {
        return { ok: false, error: "Only the owner can create elder device pairing links." };
      }
      const ts = clock.nowIsoUtc();
      const session: DeviceSessionRecord = {
        id: generateId("dev"),
        elderId: DEMO_ELDER_ID,
        deviceLabel: deviceLabel.trim() || "Elder Android Device",
        pairingToken: generateId("pair"),
        createdBy: currentUser.userId,
        createdAt: ts,
        revokedAt: null
      };
      const audit = buildMemberAuditEntry({
        id: generateId("aud"),
        elderId: DEMO_ELDER_ID,
        actorUserId: currentUser.userId,
        action: "device_session_created",
        resourceType: "device_sessions",
        resourceId: session.id,
        metadata: { deviceLabel: session.deviceLabel },
        ts
      });
      commit((prev) => ({
        ...prev,
        deviceSessions: [session, ...prev.deviceSessions],
        auditLog: [audit, ...prev.auditLog]
      }));
      return { ok: true, session };
    },
    [clock, commit, currentRole, currentUser]
  );

  const revokeDeviceSession = useCallback(
    (sessionId: string) => {
      if (!currentUser || !canManageMembers(currentRole)) {
        return { ok: false, error: "Only the owner can revoke elder device sessions." };
      }
      const ts = clock.nowIsoUtc();
      const audit = buildMemberAuditEntry({
        id: generateId("aud"),
        elderId: DEMO_ELDER_ID,
        actorUserId: currentUser.userId,
        action: "device_session_revoked",
        resourceType: "device_sessions",
        resourceId: sessionId,
        metadata: {},
        ts
      });
      commit((prev) => ({
        ...prev,
        deviceSessions: prev.deviceSessions.map((s) =>
          s.id === sessionId ? { ...s, revokedAt: ts } : s
        ),
        activeDeviceSessionId:
          prev.activeDeviceSessionId === sessionId ? null : prev.activeDeviceSessionId,
        auditLog: [audit, ...prev.auditLog]
      }));
      return { ok: true };
    },
    [clock, commit, currentRole, currentUser]
  );

  const pairElderDevice = useCallback(
    (token: string) => {
      const match = state.deviceSessions.find(
        (s) => s.pairingToken === token && s.revokedAt === null
      );
      if (!match) {
        return { ok: false, error: "Pairing link is invalid or has been revoked." };
      }
      commit((prev) => ({ ...prev, activeDeviceSessionId: match.id }));
      return { ok: true };
    },
    [commit, state.deviceSessions]
  );

  const value: AuthContextValue = {
    elderId: liveMode ? (liveAuthUser ? liveElderId ?? "" : pairedDevice?.elderId ?? "") : DEMO_ELDER_ID,
    demoMode: !liveMode,
    liveMode,
    authReady,
    refreshLiveMembership,
    currentUser,
    currentRole,
    activeDeviceSession,
    members: state.members,
    deviceSessions: state.deviceSessions,
    auditLog: state.auditLog,
    requestOtp,
    verifyOtp,
    switchDemoUser,
    enterDemoMode,
    signOutGuardian,
    inviteMember,
    updateMemberRole,
    removeMember,
    createDeviceSession,
    revokeDeviceSession,
    pairElderDevice
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}
