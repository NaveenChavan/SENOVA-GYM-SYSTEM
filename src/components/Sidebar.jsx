import { IconActivity, IconBarChart, IconFileText, IconHeart, IconHome, IconLock, IconMessageSquare, IconSettings, IconUsers, IconWallet } from "../design/icons";
import GymIdentity from "./GymIdentity";
import ProductBrand from "./ProductBrand";

const groups = [
  { label: "Daily", items: [
    ["analysis", "Home", IconHome],
    ["membersList", "Members", IconUsers],
    ["dietPlans", "Generate Diet Plan", IconHeart],
    ["attendance", "Attendance", IconActivity],
    ["payments", "Payments", IconWallet],
    ["enquiries", "Enquiries", IconMessageSquare],
  ] },
  { label: "Manage", items: [
    ["plans", "Plans", IconFileText],
    ["trainer", "Trainers", IconUsers],
    ["reports", "Reports", IconBarChart],
    ["whatsapp", "WhatsApp", IconMessageSquare],
    ["settings", "Settings", IconSettings],
    ["dietAdvanced","Settings › Advanced",IconSettings],
  ] },
];

export default function Sidebar({ demoOnly = false, dietAdvancedEnabled, activeTab, setActiveTab, gymName, gymLogo, role, ownerIdentity, onLock }) {
  return (
    <aside className="workspace-sidebar">
      <GymIdentity name={gymName} logo={gymLogo} />
      <nav aria-label="Main navigation">
        {groups.filter(group => !demoOnly || group.label === "Daily").map(({ label, items }) => (
          <div className="workspace-nav-group" key={label}>
            <p>{label}</p>
            {items.filter(([id]) => !demoOnly || ["membersList","dietPlans"].includes(id)).filter(([id]) => id!=="dietAdvanced"||dietAdvancedEnabled&&role==="staff").filter(([id]) => !["settings", "plans"].includes(id) || role === "owner").map(([id, title, Icon]) => (
              <button type="button" key={id} title={title}
                aria-current={activeTab === id || (activeTab === "members" && id === "membersList") ? "page" : undefined}
                onClick={() => setActiveTab(id)}>
                <Icon size={18} /><span>{title}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>
      <footer className="workspace-sidebar-footer">
        <div className="workspace-session">
          <span className="workspace-session-identity" title={ownerIdentity}>
            {role === "owner" && ownerIdentity && <strong>{ownerIdentity}</strong>}
            <small>{role === "owner" ? "Owner" : "Staff"}</small>
          </span>
          {!demoOnly&&<button type="button" onClick={onLock} title="Lock workspace" aria-label="Lock workspace"><IconLock size={17} /></button>}
        </div>
        <ProductBrand compact />
      </footer>
    </aside>
  );
}
