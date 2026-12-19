import React, { useState, useEffect, useCallback } from "react";

import Sidebar from "./components/Sidebar";
import OverviewGrid from "./components/OverviewGrid";
import MembersPage from "./components/MembersPage";
import MembersList from "./components/MembersList";
import PendingPaymentsReport from "./components/reports/PendingPaymentsReport";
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

const DietPlans=React.lazy(()=>import("./components/FastDietPlans"));
const DietAdvanced=React.lazy(()=>import("./components/DietPlans"));

function App() {
  const [activeTab, setActiveTab] = useState("membersList");
  const [focusBackup, setFocusBackup] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);
  const [showSetupRecovery, setShowSetupRecovery] = useState(false);
  const [session, setSession] = useState(null);
  const [profileMemberId, setProfileMemberId] = useState(null);
  const [memberAction, setMemberAction] = useState(null);
  const [enquiry, setEnquiry] = useState(null);
  const clearEnquiry = useCallback(() => setEnquiry(null), []);

  // Subscribe to store
  const settings = useGymStore((state) => state.settings);
  const settingsLoaded = useGymStore((state) => state.settingsLoaded);
  const settingsError = useGymStore((state) => state.settingsError);
  const role = useGymStore((state) => state.role);
  const [dietStatus,setDietStatus]=useState({enabled:false,preview:false});
  const dietEnabled=dietStatus.enabled||dietStatus.preview;
  useEffect(()=>{let live=true;setDietStatus({enabled:false,preview:false});if(role)window.electron?.ipcRenderer.invoke("diet-status").then(r=>{if(live)setDietStatus(r.data??{enabled:false,preview:false});}).catch(()=>{});return()=>{live=false;};},[role]);
  const accountEmail = useGymStore((state) => state.licenseState?.email);
  const setRole = useGymStore((state) => state.setRole);
  const initializeListeners = useGymStore((state) => state.initializeListeners);
  const refreshAll = useGymStore((state) => state.refreshAll);

  const applyRole = useCallback((next) => {
    if (useGymStore.getState().role === next) return;
    setRole(next);
    setIsInitialized(false);
    setShowSetupRecovery(false);
    setActiveTab("membersList");
    setFocusBackup(false);
    setProfileMemberId(null);
    setMemberAction(null);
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
      <>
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
      </>
    );
  }

  return (
    <div className="workspace-shell">
      <Sidebar dietEnabled={dietEnabled} dietAdvancedEnabled={dietStatus.enabled}
        role={role}
        gymName={settings.gymName}
        gymLogo={settings.gymLogo}
        ownerIdentity={role === "owner" ? settings.ownerName || accountEmail : undefined}
        onLock={() => window.electron?.ipcRenderer.invoke("lock-session")}
        activeTab={activeTab}
        setActiveTab={(tab) => {
          setFocusBackup(false);
          setProfileMemberId(null);
          setMemberAction(null);
          setActiveTab(tab);
          window.scrollTo(0, 0);
        }}
      />

      <main className="workspace-main">
        <LicenseBanner />
        <DataWarningsBanner />
        {role === "owner" && (settings.backupHealth?.result === "failed" || settings.cloudBackupHealth?.result === "failed") && (
          <div role="alert" className="border-b border-slate-200 bg-slate-50 px-5 py-3 text-sm font-semibold text-rose-800">
            The last backup attempt failed. Open Backup health in Settings for the last verified backup.
          </div>
        )}
        <div hidden={activeTab !== "members"}>
          <MembersPage active={activeTab === "members"} enquiry={enquiry} onEnquiryConverted={clearEnquiry}
            onViewMember={(id) => { setProfileMemberId(id); setActiveTab("membersList"); }} />
        </div>

        {activeTab === "enquiries" && <EnquiriesPage onConvert={(entry) => {
          setEnquiry(entry);
          setActiveTab("members");
        }} />}

        {activeTab === "membersList" && (
          <MembersList onOpenDiet={dietEnabled ? () => setActiveTab("dietPlans") : undefined} selectedMemberId={profileMemberId} onViewProfile={setProfileMemberId}
            requestedAction={memberAction} onActionHandled={() => setMemberAction(null)}
            onCloseProfile={() => setProfileMemberId(null)}
            onRegister={() => { setActiveTab("members"); window.scrollTo(0, 0); }} />
        )}

        {activeTab === "trainer" && <TrainerDashboard onViewMembership={(id) => { setProfileMemberId(id); setActiveTab("membersList"); }} />}

        {activeTab === "attendance" && <AttendancePage />}

        {activeTab === "payments" && (
          <section className="workspace-section">
            <header className="workspace-page-title"><h2>Payments</h2></header>
            <PendingPaymentsReport />
          </section>
        )}

        {activeTab === "analysis" && <OverviewGrid
          onOpenBackup={role === "owner" ? () => {
            setFocusBackup(true);
            setActiveTab("settings");
          } : undefined}
          onOpenMember={(id) => {
            setProfileMemberId(id);
            setActiveTab("membersList");
            window.scrollTo(0, 0);
          }}
          onMemberAction={(id, type) => {
            setMemberAction({ id, type });
            setProfileMemberId(id);
            setActiveTab("membersList");
            window.scrollTo(0, 0);
          }} />}

        {activeTab === "dietPlans" && dietEnabled && <React.Suspense fallback={<p>Loading Diet Plans…</p>}><DietPlans owner={role==="owner"} initialMemberId={profileMemberId} enabled={dietStatus.enabled} staffExport={dietStatus.staffExport}/></React.Suspense>}
        {activeTab === "dietAdvanced" && dietStatus.enabled && <React.Suspense fallback={<p>Loading Advanced Settings…</p>}><DietAdvanced advancedOnly owner={role==="owner"} initialMemberId={profileMemberId}/></React.Suspense>}
        {activeTab === "reports" && <ReportsPage />}

        {activeTab === "whatsapp" && <WhatsAppHistory />}

        {role === "owner" && (activeTab === "settings" || activeTab === "plans") && (
          <SettingsPage key={activeTab} openPlans={activeTab === "plans"} focusBackup={focusBackup} onOpenDietAdvanced={dietStatus.enabled?()=>setActiveTab("dietAdvanced"):undefined} />
        )}
      </main>
    </div>
  );
}

export default App;
