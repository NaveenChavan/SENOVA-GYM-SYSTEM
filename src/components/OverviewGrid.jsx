import { useEffect, useMemo, useState } from "react";
import useGymStore from "../store/gymStore";
import { localDateStr, memberStatus } from "../../shared/dates.js";
import { pageRange } from "../../shared/pagination.js";
import { formatDateTime, formatMoney, formatMonth } from "../utils/displayFormat";
import { membersNeedingAttention } from "../utils/memberDisplay";
import { describeBackupHealth } from "../../shared/backupHealth.js";
import MemberAttention from "./MemberAttention";
import PageControls from "./ui/PageControls";

export default function OverviewGrid({ onOpenMember, onMemberAction, onOpenBackup }) {
  const members = useGymStore((state) => state.members);
  const loading = useGymStore((state) => state.membersLoading);
  const readOnly = useGymStore((state) => state.licenseState?.readOnly);
  const localBackup = useGymStore((state) => state.settings.backupHealth);
  const cloudBackup = useGymStore((state) => state.settings.cloudBackupHealth);
  const autoBackupEnabled = useGymStore((state) => state.settings.autoBackupEnabled);
  const cloudEnabled = useGymStore((state) => state.licenseState?.cloudEnabled);
  const autoCloudBackupEnabled = useGymStore((state) => state.settings.cloudBackupEnabled);
  const [summary, setSummary] = useState(null);
  const [monthTotal, setMonthTotal] = useState(null);
  const [page, setPage] = useState(1);
  const today = localDateStr();

  useEffect(() => {
    const ipc = window.electron?.ipcRenderer;
    if (!ipc) return;
    const [year, month] = today.split("-");
    const stopSummary = ipc.on("get-report-summary-response", (_event, result) => {
      if (result.success) setSummary(result.data);
    });
    const stopRevenue = ipc.on("get-report-revenue-summary-response", (_event, result) => {
      if (result.success) setMonthTotal(result.data.reduce((total, row) => total + Number(row.totalPaid || 0), 0));
    });
    ipc.send("get-report-summary");
    ipc.send("get-report-revenue-summary", { year, month });
    return () => {
      stopSummary();
      stopRevenue();
    };
  }, [members, today]);

  const attention = useMemo(() => membersNeedingAttention(members, today), [members, today]);
  const pagination = pageRange(attention.length, page);
  const plans = new Map();
  let active = 0;
  for (const member of members) {
    if (memberStatus(member, today) === "Active") active += 1;
    if (member.plan) plans.set(member.plan, (plans.get(member.plan) || 0) + 1);
  }

  return (
    <div className="workspace-section home-dashboard">
      <header className="workspace-page-title">
        <h2>Home</h2>
        <p>Memberships, payments and what needs your attention.</p>
      </header>

      {onOpenBackup && (
        <section className="ui-card home-backup" aria-labelledby="home-backup-heading">
          <div className="home-backup-heading">
            <h3 id="home-backup-heading">Backup health</h3>
            <button type="button" className="desk-button" onClick={onOpenBackup}>Open Backup &amp; Restore</button>
          </div>
          <dl className="home-backup-summary">
            <BackupStatus label="Local backup" status={localBackup}
              schedule={autoBackupEnabled ? "Automatic daily backup on" : "Automatic daily backup off"} />
            {cloudEnabled ? <BackupStatus label="Cloud backup" status={cloudBackup} location="cloud"
              schedule={autoCloudBackupEnabled ? "Automatic cloud backup on" : "Automatic cloud backup off"} />
              : <div><dt>Cloud backup</dt><dd>Unavailable in this build.</dd></div>}
          </dl>
        </section>
      )}

      <section className="ui-card" aria-labelledby="attention-heading" aria-busy={loading}>
        <h3 id="attention-heading">Needs attention</h3>
        {loading && members.length === 0 ? <p className="ui-empty" role="status">Loading members…</p> : (
          <>
            <MemberAttention items={attention.slice(pagination.start, pagination.end)} onOpen={onOpenMember} onAction={onMemberAction} readOnly={readOnly} />
            <PageControls pagination={pagination} onPage={setPage} label="Members who need attention" />
          </>
        )}
      </section>

      <dl className="quiet-stats" aria-label="Gym totals">
        <div><dt>Active members</dt><dd>{loading && members.length === 0 ? "—" : active}</dd><small>As of today</small></div>
        <div><dt>Collected this month</dt><dd>{formatMoney(monthTotal)}</dd><small>{formatMonth(today.slice(0, 7))}</small></div>
        <div><dt>Dues pending</dt><dd>{formatMoney(summary?.totalPending)}</dd><small>Current balance, rounded</small></div>
      </dl>

      <section className="ui-card" aria-labelledby="plans-overview-heading">
        <h3 id="plans-overview-heading">Plan distribution</h3>
        {plans.size === 0 ? <p className="ui-empty">Plans with enrolled members appear here.</p> : (
          <ul className="plan-distribution">
            {[...plans].map(([plan, count]) => (
              <li key={plan}>
                <div><span>{plan}</span><span>{count} {count === 1 ? "member" : "members"}</span></div>
                <progress aria-label={plan} value={count} max={members.length} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}


function BackupStatus({ label, status, schedule, location }) {
  const health = describeBackupHealth(status, undefined, location);
  return (
    <div>
      <dt>{label}</dt>
      <dd data-backup-tone={health.tone}>{health.text}</dd>
      {status?.verifiedAt && <dd>Last verified {formatDateTime(status.verifiedAt)}</dd>}
      <dd>{schedule}</dd>
    </div>
  );
}
