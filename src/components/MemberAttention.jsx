import { formatDate, formatMoney } from "../utils/displayFormat";

export default function MemberAttention({ items, onOpen, onAction, readOnly = false }) {
  if (!items.length) return <p className="ui-empty">Nothing needs attention today.</p>;

  return (
    <ul className="attention-list">
      {items.map(({ member, expiry, hasDues }) => (
        <li key={member.id}>
          <div>
            <button type="button" className="ui-link attention-name" onClick={() => onOpen(member.id)}>{member.name}</button>
            <div className="attention-reasons">
              {expiry && <span className={expiry === "expired" ? "status-danger" : "status-warn"}>
                {expiry === "expired" ? "Expired" : "Expires"} {formatDate(member.expiryDate)}
              </span>}
              {hasDues && <span className="status-danger">{formatMoney(member.amountPending)} due</span>}
            </div>
          </div>
          {onAction && <div className="member-actions">
            {expiry && <button type="button" className="desk-button" disabled={readOnly} onClick={() => onAction(member.id, "renew")}>Renew</button>}
            {hasDues && <button type="button" className="desk-button" disabled={readOnly} onClick={() => onAction(member.id, "collect")}>Collect</button>}
          </div>}
        </li>
      ))}
    </ul>
  );
}
