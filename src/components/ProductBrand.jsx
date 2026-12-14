import mark from "../assets/logo.jpeg";

export default function ProductBrand({ intro = false, compact = false }) {
  const variant = intro ? " product-brand-intro" : compact ? " product-brand-compact" : "";
  return (
    <div className={`product-brand${variant}`}>
      <span className="product-brand-mark"><img src={mark} alt="" /></span>
      <span className="product-brand-text">
        <strong>LiftRoster</strong>
        <small>by SENOVA Digital Labs</small>
      </span>
    </div>
  );
}
