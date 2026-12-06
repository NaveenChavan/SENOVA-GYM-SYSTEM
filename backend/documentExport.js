const fs = require("node:fs");
const path = require("node:path");

function writeDocumentExport(filePath, data, userDataDir) {
  const directory = fs.realpathSync(path.dirname(filePath));
  const protectedDir = fs.realpathSync(userDataDir);
  const relative = path.relative(protectedDir, directory);
  if (!relative || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`))) {
    throw new Error("Save this document outside SENOVA’s application data folder.");
  }
  const destination = path.join(directory, path.basename(filePath));
  const stagingDir = fs.mkdtempSync(path.join(directory, ".senova-export-"));
  try {
    const staged = path.join(stagingDir, "document");
    fs.writeFileSync(staged, data, { mode: 0o600 });
    // Replace the directory entry without truncating its old inode or following a link.
    fs.renameSync(staged, destination);
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}

module.exports = { writeDocumentExport };
