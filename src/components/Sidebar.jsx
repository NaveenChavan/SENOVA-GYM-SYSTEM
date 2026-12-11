import logo from "../assets/logo.jpeg";
import { IconActivity, IconBarChart, IconDumbbell, IconFileText, IconLock, IconMessageSquare, IconSettings, IconUserPlus, IconUsers } from "../design/icons";

const groups = [
  { label: "Front desk", items: [
    ["members", "Register member", IconUserPlus],
    ["membersList", "Members", IconUsers],
    ["attendance", "Attendance", IconActivity],
    ["enquiries", "Enquiries", IconMessageSquare],
  ] },
  { label: "Management", items: [
    ["trainer", "Trainers", IconDumbbell],
    ["analysis", "Overview", IconBarChart],
    ["reports", "Reports", IconFileText],
    ["whatsapp", "WhatsApp", IconMessageSquare],
    ["settings", "Settings", IconSettings],
  ] },
];

export default function Sidebar({ activeTab, setActiveTab, gymName, role, onLock }) {
  return (
    <aside className="workspace-sidebar">
      <div className="workspace-brand">
        <img src={logo} alt="" width="38" height="38" />
        <div><strong>SENOVA Gym</strong><small>{gymName || "Gym workspace"}</small></div>
      </div>
      <nav aria-label="Main navigation">
        {groups.map(({ label, items }) => (
          <div className="workspace-nav-group" key={label}>
            <p>{label}</p>
            {items.filter(([id]) => id !== "settings" || role === "owner").map(([id, title, Icon]) => (
              <button type="button" key={id} aria-current={activeTab === id ? "page" : undefined} onClick={() => setActiveTab(id)}>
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
