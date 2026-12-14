export default function GymIdentity({ name, logo }) {
  const displayName = typeof name === "string" && name.trim() ? name.trim() : "Your gym";
  const image = typeof logo === "string" && logo.startsWith("data:image/png;base64,") ? logo : "";
  return (
    <div className="gym-identity" title={displayName}>
      <span className={`gym-identity-mark${image ? " has-logo" : ""}`} aria-hidden="true">
        {image ? <img src={image} alt="" /> : Array.from(displayName)[0].toLocaleUpperCase()}
      </span>
      <strong>{displayName}</strong>
    </div>
  );
}
