import React, { useState, useEffect } from "react";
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
import OnboardingWizard from "./components/OnboardingWizard";
import DataWarningsBanner from "./components/ui/DataWarningsBanner";
import LicenseBanner from "./components/ui/LicenseBanner";
import useGymStore from "./store/gymStore";
import { UIProvider } from "./context/UIContext";

function App() {
  const [activeTab, setActiveTab] = useState("members");
  const [isInitialized, setIsInitialized] = useState(false);
  // Full-page member profile view, opened by clicking a member's name in
  // MembersList. Kept in App (not MembersList's own state) so it renders as
  // its own page instead of expanding inline within the members table.
  const [profileMemberId, setProfileMemberId] = useState(null);

  // Subscribe to store
  const settings = useGymStore((state) => state.settings);
  const initializeListeners = useGymStore((state) => state.initializeListeners);
  const refreshAll = useGymStore((state) => state.refreshAll);

  // Initialize IPC listeners once on app mount
  useEffect(() => {
    initializeListeners();
  }, [initializeListeners]);

  // Check if gym is already set up (controls onboarding wizard)
  useEffect(() => {
    if (settings && settings.gymName) {
      setIsInitialized(true);
    }
  }, [settings]);

  // Until the gym details are saved (first run), show the setup wizard instead of the dashboard
  if (!isInitialized) {
    return (
      <UIProvider>
        <DataWarningsBanner />
        <OnboardingWizard onWizardComplete={() => { setIsInitialized(true); refreshAll(); }} />
      </UIProvider>
    );
  }

  return (
    <UIProvider>
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 antialiased font-sans">
      {/* Dynamic Deep Navy Side-Bar Layer */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={(tab) => {
          setProfileMemberId(null);
          setActiveTab(tab);
        }}
      />

      <div className="pl-64 min-h-screen bg-[#F8FAFC]">
        <LicenseBanner />
        <DataWarningsBanner />
        {activeTab === "members" && <MembersPage />}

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

        {activeTab === "settings" && <SettingsPage />}
      </div>
    </div>
    </UIProvider>
  );
}

export default App;
