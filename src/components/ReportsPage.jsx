import { IconActivity, IconDumbbell, IconFileText, IconLineChart, IconTimer, IconWallet } from "../design/icons";
import React, { useState } from "react";
import PendingPaymentsReport from "./reports/PendingPaymentsReport";
import ExpiringMembersReport from "./reports/ExpiringMembersReport";
import AttendanceReport from "./reports/AttendanceReport";
import RevenueReport from "./reports/RevenueReport";
import MemberGrowthReport from "./reports/MemberGrowthReport";
import TrainerReport from "./reports/TrainerReport";
import ReportSummaryCards from "./reports/ReportSummaryCards";
import ChurnRadarReport from "./reports/ChurnRadarReport";

const reportTabs = [
  { id: "pending", label: "Dues and Daily Closing", icon: <IconWallet size={18} className="inline-block shrink-0" /> },
  { id: "expiring", label: "Expiring Members", icon: <IconTimer size={18} className="inline-block shrink-0" /> },
  { id: "attendance", label: "Attendance", icon: <IconFileText size={18} className="inline-block shrink-0" /> },
  { id: "revenue", label: "Revenue Snapshot", icon: <IconLineChart size={18} className="inline-block shrink-0" /> },
  { id: "growth", label: "Member Growth", icon: <IconActivity size={18} className="inline-block shrink-0" /> },
  { id: "churn", label: "Churn Radar", icon: <IconLineChart size={18} className="inline-block shrink-0" /> },
  { id: "trainer", label: "Trainer Load", icon: <IconDumbbell size={18} className="inline-block shrink-0" /> },
];

const ReportsPage = () => {
  const [activeReport, setActiveReport] = useState("pending");

  return (
    <div className="workspace-section space-y-6">
      {/* Header */}
      <header className="workspace-page-title">
        <h2>Reports</h2>
        <p>Review gym performance and export reports.</p>
      </header>

      {/* Summary Cards */}
      <ReportSummaryCards />

      {/* Report Tab Selector */}
      <div className="member-profile-nav" role="group" aria-label="Report type">
        {reportTabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveReport(tab.id)}
            type="button"
            aria-pressed={activeReport === tab.id}
            className="inline-flex items-center gap-2"
          >
            <span>{tab.icon}</span>
            {tab.label}
          </button>
        ))}
      </div>

      {/* Active Report Content */}
      <div>
        {activeReport === "pending" && <PendingPaymentsReport />}
        {activeReport === "expiring" && <ExpiringMembersReport />}
        {activeReport === "attendance" && <AttendanceReport />}
        {activeReport === "revenue" && <RevenueReport />}
        {activeReport === "growth" && <MemberGrowthReport />}
        {activeReport === "churn" && <ChurnRadarReport />}
        {activeReport === "trainer" && <TrainerReport />}
      </div>
    </div>
  );
};

export default ReportsPage;
