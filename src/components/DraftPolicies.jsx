export default function DraftPolicies() {
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700" aria-label="Draft policies">
      <details className="space-y-2">
        <summary className="cursor-pointer font-semibold">Privacy notice draft</summary>
        <p>The gym stores member records, photos, and face-matching measurements on this PC. Check-in by name or phone is also available. Ask the gym for a copy or erasure of your information.</p>
        <p>Erasure removes information from the active database. Existing backups may retain it until they expire. Cloud backups are optional and encrypted using the Owner’s passphrase.</p>
        <p>Phone photo capture uses unencrypted HTTP. Use a private staff network or phone hotspot.</p>
      </details>
      <details className="space-y-2">
        <summary className="cursor-pointer font-semibold">Software license agreement placeholder</summary>
        <p>The full software license agreement is pending Owner and legal review. This placeholder applies to the test build and does not request acceptance of an agreement.</p>
      </details>
    </section>
  );
}
