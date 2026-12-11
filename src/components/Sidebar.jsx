import { IconActivity, IconBarChart, IconDumbbell, IconFileText, IconLock, IconMessageSquare, IconSettings, IconUsers, IconWallet } from "../design/icons";

const groups = [
  { label: "Front desk", items: [
    ["membersList", "Members", IconUsers],
    ["attendance", "Attendance", IconActivity],
    ["payments", "Payments", IconWallet],
    ["plans", "Plans", IconFileText],
    ["reports", "Reports", IconBarChart],
  ] },
  { label: "Management", items: [
    ["enquiries", "Enquiries", IconMessageSquare],
    ["trainer", "Trainers", IconDumbbell],
    ["analysis", "Overview", IconBarChart],
    ["whatsapp", "WhatsApp", IconMessageSquare],
    ["settings", "Settings", IconSettings],
  ] },
];

export default function Sidebar({ activeTab, setActiveTab, gymName, role, onLock }) {
  return (
    <aside className="workspace-sidebar">
      <div className="workspace-brand">
        <span className="workspace-mark" aria-hidden="true">S</span>
        <div><strong>SENOVA Gym</strong>{gymName && <small title={gymName}>{gymName}</small>}</div>
      </div>
      <nav aria-label="Main navigation">
        {groups.map(({ label, items }) => (
          <div className="workspace-nav-group" key={label}>
            {items.filter(([id]) => !["settings", "plans"].includes(id) || role === "owner").map(([id, title, Icon]) => (
              <button type="button" key={id} title={title}
                aria-current={activeTab === id || (activeTab === "members" && id === "membersList") ? "page" : undefined}
                onClick={() => setActiveTab(id)}>
                <Icon size={18} /><span>{title}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="workspace-session">
        <span>{role === "owner" ? "Owner" : "Staff"}</span>
        <button type="button" onClick={onLock} title="Lock workspace" aria-label="Lock workspace"><IconLock size={17} /></button>
      </div>
    </aside>
  );
}
