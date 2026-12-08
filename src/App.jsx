import React, { useState, useEffect, useCallback } from "react";
import Sidebar from "./components/Sidebar";
import OverviewGrid from "./components/OverviewGrid";
import MembersPage from "./components/MembersPage";
import MembersList from "./components/MembersList";
import MemberProfilePage from "./components/MemberProfilePage";
import WhatsAppHistory from "./components/WhatsAppHistory";
import SettingsPage from "./components/SettingsPage";
import TrainerDashboard from "./components/TrainerDashboard";
import AttendancePage from "./components/AttendancePage";
import ReportsPage from "./components/ReportsPage";
import EnquiriesPage from "./components/EnquiriesPage";
import OnboardingWizard from "./components/OnboardingWizard";
import DataWarningsBanner from "./components/ui/DataWarningsBanner";
import LicenseBanner from "./components/ui/LicenseBanner";
import LockScreen from "./components/LockScreen";
import useGymStore from "./store/gymStore";
import { UIProvider } from "./context/UIContext";

function App() {
  const [activeTab, setActiveTab] = useState("members");
  const [isInitialized, setIsInitialized] = useState(false);
  const [showSetupRecovery, setShowSetupRecovery] = useState(false);
  const [session, setSession] = useState(null);
  // Full-page member profile view, opened by clicking a member's name in
  // MembersList. Kept in App (not MembersList's own state) so it renders as
  // its own page instead of expanding inline within the members table.
  const [profileMemberId, setProfileMemberId] = useState(null);
  const [enquiry, setEnquiry] = useState(null);
  const clearEnquiry = useCallback(() => setEnquiry(null), []);

  // Subscribe to store
  const settings = useGymStore((state) => state.settings);
  const settingsLoaded = useGymStore((state) => state.settingsLoaded);
  const settingsError = useGymStore((state) => state.settingsError);
  const role = useGymStore((state) => state.role);
  const setRole = useGymStore((state) => state.setRole);
  const initializeListeners = useGymStore((state) => state.initializeListeners);
  const refreshAll = useGymStore((state) => state.refreshAll);

  const applyRole = useCallback((next) => {
    if (useGymStore.getState().role === next) return;
    setRole(next);
    setIsInitialized(false);
    setShowSetupRecovery(false);
    setActiveTab("members");
    setProfileMemberId(null);
    setEnquiry(null);
    if (next) refreshAll();
  }, [setRole, refreshAll]);

  const refreshRole = useCallback(async () => {
    const status = await window.electron?.ipcRenderer.invoke("get-role-status");
    if (status) {
      setSession(status);
      applyRole(status.role);
    }
  }, [applyRole]);

  // Initialize IPC listeners once on app mount
  useEffect(() => {
    initializeListeners();
  }, [initializeListeners]);

  useEffect(() => {
    const ipc = window.electron?.ipcRenderer;
    if (!ipc) return;
    const handleChange = (_event, next) => {
      applyRole(next);
      void refreshRole().catch(() => {});
    };
    const remove = ipc.on("role-change", handleChange);
    void refreshRole().catch(() => {});
    return remove;
  }, [applyRole, refreshRole]);

  useEffect(() => {
    if (!role) return;
    let lastActivity = 0;
    const activity = (event) => {
      if (event.isTrusted && Date.now() - lastActivity >= 1000) {
        lastActivity = Date.now();
        window.electron?.ipcRenderer.send("session-activity");
      }
    };
    for (const name of ["keydown", "pointerdown", "wheel"]) window.addEventListener(name, activity);
    return () => { for (const name of ["keydown", "pointerdown", "wheel"]) window.removeEventListener(name, activity); };
  }, [role]);

  // Check if gym is already set up (controls onboarding wizard)
  useEffect(() => {
    if (settings && settings.gymName) {
      setIsInitialized(true);
    }
  }, [settings]);

  if (!role) return <LockScreen status={session} reloadStatus={refreshRole} />;
  if (!settingsLoaded) return <p className="p-6 text-sm text-slate-700">{settingsError || "Loading gym settings…"}</p>;

  // Until the gym details are saved (first run), show the setup wizard instead of the dashboard
  if (!isInitialized) {
    return (
      <UIProvider>
        <DataWarningsBanner />
        {showSetupRecovery ? (
          <div className="mx-auto max-w-5xl p-6">
            <button type="button" onClick={() => setShowSetupRecovery(false)} className="mb-4 text-sm font-semibold text-blue-700">Back to setup</button>
            <SettingsPage />
          </div>
        ) : (
          <OnboardingWizard onOpenRecovery={() => setShowSetupRecovery(true)}
            onWizardComplete={() => { setIsInitialized(true); refreshAll(); }} />
        )}
      </UIProvider>
    );
  }

  return (
    <UIProvider>
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 antialiased font-sans">
      {/* Dynamic Deep Navy Side-Bar Layer */}
      <Sidebar
        role={role}
        onLock={() => window.electron?.ipcRenderer.invoke("lock-session")}
        activeTab={activeTab}
        setActiveTab={(tab) => {
          setProfileMemberId(null);
          setEnquiry(null);
          setActiveTab(tab);
        }}
      />

      <div className="pl-64 min-h-screen bg-[#F8FAFC]">
        <LicenseBanner />
        <DataWarningsBanner />
        {role === "owner" && (settings.backupHealth?.result === "failed" || settings.cloudBackupHealth?.result === "failed") && (
          <div role="alert" className="border-b border-rose-200 bg-rose-50 px-5 py-3 text-sm font-semibold text-rose-800">
            The last backup attempt failed. Open Backup health in Settings for the last verified backup.
          </div>
        )}
        {activeTab === "members" && <MembersPage enquiry={enquiry} onEnquiryConverted={clearEnquiry} />}

        {activeTab === "enquiries" && <EnquiriesPage onConvert={(entry) => {
          setEnquiry(entry);
          setActiveTab("members");
        }} />}

        {activeTab === "membersList" && (
          profileMemberId ? (
            <MemberProfilePage
              memberId={profileMemberId}
              onBack={() => setProfileMemberId(null)}
            />
          ) : (
            <MembersList onViewProfile={(id) => setProfileMemberId(id)} />
          )
        )}

        {activeTab === "trainer" && <TrainerDashboard />}

        {activeTab === "attendance" && <AttendancePage />}

        {activeTab === "analysis" && <OverviewGrid />}

        {activeTab === "reports" && <ReportsPage />}

        {activeTab === "whatsapp" && <WhatsAppHistory />}

        {activeTab === "settings" && role === "owner" && <SettingsPage />}
      </div>
    </div>
    </UIProvider>
  );
}

export default App;
