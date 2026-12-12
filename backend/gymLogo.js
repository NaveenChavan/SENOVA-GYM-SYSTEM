const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_BYTES = 1024 * 1024;

function validateGymLogo(value) {
  if (value === "") return "";
  const invalid = () => new Error("Choose a valid gym logo under 1 MB.");
  if (typeof value !== "string" || value.length > 22 + Math.ceil(MAX_BYTES / 3) * 4) throw invalid();
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw invalid();
  const bytes = Buffer.from(match[1], "base64");
  if (bytes.length > MAX_BYTES || bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)
    || bytes.toString("ascii", 12, 16) !== "IHDR" || bytes.toString("base64") !== match[1]) throw invalid();
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width < 1 || height < 1 || width > 256 || height > 256) throw invalid();
  return value;
}

module.exports = { validateGymLogo };
