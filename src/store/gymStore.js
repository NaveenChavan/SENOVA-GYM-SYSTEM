import { create } from "zustand";

const windowElectron = window.electron || null;

/**
 * Centralized Zustand Store for Senova Gym System
 *
 * Single source of truth for: members, trainers, settings.
 * All IPC listeners are registered ONCE here — components simply subscribe.
 */

// Named handler references stored outside the store so cleanup can target them precisely
let _handleMembersResponse = null;
let _handleTrainersResponse = null;
let _handleSettingsResponse = null;

// Member photos are fetched one at a time (the member list carries only
// hasPhoto) and cached here. Holding the promise de-duplicates concurrent
// requests; the oldest entries are dropped past PHOTO_CACHE_LIMIT.
const PHOTO_CACHE_LIMIT = 150;
const photoCache = new Map(); // memberId -> Promise<string|null>

const useGymStore = create((set, get) => ({
  // ─── State ───────────────────────────────────────────────
  members: [],
  trainers: [],
  settings: {},
  role: null,
  settingsLoaded: false,
  licenseState: null, // { mode: "trial"|"licensed"|"expired", readOnly, daysLeft, ... } from main.js

  membersLoading: false,
  trainersLoading: false,
  settingsLoading: false,

  membersError: null,
  trainersError: null,
  settingsError: null,

  initialized: false, // IPC listeners registered flag

  setRole: (role) => {
    if (get().role === role) return;
    photoCache.clear();
    set({ role, members: [], trainers: [], settings: {}, settingsLoaded: false, licenseState: null });
  },

  // ─── Actions ─────────────────────────────────────────────

  refreshMembers: () => {
    if (!windowElectron) return;
    set({ membersLoading: true, membersError: null });
    windowElectron.ipcRenderer.send("get-members");
  },

  refreshTrainers: () => {
    if (!windowElectron) return;
    set({ trainersLoading: true, trainersError: null });
    windowElectron.ipcRenderer.send("get-trainers");
  },

  refreshSettings: () => {
    if (!windowElectron) return;
    set({ settingsLoading: true, settingsError: null });
    windowElectron.ipcRenderer.send("get-settings");
  },

  getMemberPhoto: (id) => {
    if (!windowElectron) return Promise.resolve(null);
    const key = String(id);
    if (photoCache.has(key)) {
      const cached = photoCache.get(key);
      photoCache.delete(key); // re-insert: most recently used goes last
      photoCache.set(key, cached);
      return cached;
    }
    const request = windowElectron.ipcRenderer
      .invoke("get-member-photo", id)
      .then((res) => (res?.success ? res.photo : null))
      .catch(() => null);
    photoCache.set(key, request);
    if (photoCache.size > PHOTO_CACHE_LIMIT) photoCache.delete(photoCache.keys().next().value);
    return request;
  },

  // Call after a photo may have changed (profile save, retake).
  clearPhotoCache: () => photoCache.clear(),

  refreshLicense: async () => {
    if (!windowElectron) return;
    const res = await windowElectron.ipcRenderer.invoke("get-license-status");
    if (get().role && res?.success) set({ licenseState: { ...res.data, email: get().role === "owner" ? res.data.email : undefined } });
  },

  refreshAll: () => {
    const { refreshMembers, refreshTrainers, refreshSettings, refreshLicense } = get();
    refreshMembers();
    refreshTrainers();
    refreshSettings();
    refreshLicense();
  },

  // ─── IPC Listener Initialization (called once at app mount) ──

  initializeListeners: () => {
    if (get().initialized) return; // Prevent duplicate registration
    if (!windowElectron) return;

    const ipc = windowElectron.ipcRenderer;

    // Members response handler
    _handleMembersResponse = (_event, arg) => {
      if (!get().role) return;
      if (arg.success) {
        set({ members: arg.data, membersLoading: false, membersError: null });
      } else {
        set({
          membersLoading: false,
          membersError: arg.error || "Failed to fetch members",
        });
      }
    };

    // Trainers response handler
    _handleTrainersResponse = (_event, arg) => {
      if (!get().role) return;
      if (arg.success) {
        set({ trainers: arg.data, trainersLoading: false, trainersError: null });
      } else {
        set({
          trainersLoading: false,
          trainersError: arg.error || "Failed to fetch trainers",
        });
      }
    };

    // Settings response handler
    _handleSettingsResponse = (_event, arg) => {
      if (!get().role) return;
      if (arg.success) {
        set({ settings: arg.data, settingsLoaded: true, settingsLoading: false, settingsError: null });
      } else {
        set({
          settingsLoading: false,
          settingsError: arg.error || "Failed to fetch settings",
        });
      }
    };

    ipc.on("get-members-response", _handleMembersResponse);
    ipc.on("get-trainers-response", _handleTrainersResponse);
    ipc.on("get-settings-response", _handleSettingsResponse);
    ipc.on("license-change", () => { if (get().role) void get().refreshLicense().catch(() => {}); });

    set({ initialized: true });

    // Perform initial data fetch
    get().refreshAll();
  },

  // ─── Cleanup (called on app unmount if needed) ───────────

  cleanupListeners: () => {
    if (!windowElectron) return;
    const ipc = windowElectron.ipcRenderer;

    if (_handleMembersResponse) {
      ipc.removeListener("get-members-response", _handleMembersResponse);
      _handleMembersResponse = null;
    }
    if (_handleTrainersResponse) {
      ipc.removeListener("get-trainers-response", _handleTrainersResponse);
      _handleTrainersResponse = null;
    }
    if (_handleSettingsResponse) {
      ipc.removeListener("get-settings-response", _handleSettingsResponse);
      _handleSettingsResponse = null;
    }

    set({ initialized: false });
  },
}));

export default useGymStore;
