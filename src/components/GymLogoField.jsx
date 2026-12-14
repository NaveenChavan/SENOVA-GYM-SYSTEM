import { useUI } from "../context/UIContext";

export default function GymLogoField({ logo, onChange, busy, onBusyChange }) {
  const { showToast } = useUI();

  async function chooseLogo(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;
    if (!/\.(png|jpe?g|svg)$/i.test(file.name) || file.size > 1024 * 1024) {
      showToast("Choose a PNG, JPG or SVG logo under 1 MB.", "error");
      return;
    }

    onBusyChange(true);
    let url;
    try {
      const mime = /\.svg$/i.test(file.name) ? "image/svg+xml" : /\.png$/i.test(file.name) ? "image/png" : "image/jpeg";
      // Decode SVG as an image and save only the rasterized PNG.
      const image = new Image();
      url = URL.createObjectURL(file.slice(0, file.size, mime));
      image.src = url;
      await image.decode();
      const scale = Math.min(1, 256 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      onChange(canvas.toDataURL("image/png"));
    } catch {
      showToast("Could not open that logo. Choose a valid PNG, JPG or SVG image.", "error");
    } finally {
      if (url) URL.revokeObjectURL(url);
      onBusyChange(false);
    }
  }

  return (
    <div className="gym-logo-field">
      <label className="setup-field">
        Gym logo <small>Optional</small>
        <input type="file" accept=".png,.jpg,.jpeg,.svg" disabled={busy} onChange={chooseLogo} />
        <small>PNG, JPG or SVG · 1 MB maximum</small>
      </label>
      {logo && <button type="button" className="desk-button" disabled={busy}
        onClick={() => onChange("")}>Remove logo</button>}
    </div>
  );
}
