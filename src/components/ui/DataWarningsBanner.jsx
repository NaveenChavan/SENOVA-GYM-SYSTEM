import React, { useEffect, useState } from "react";
import useGymStore from "../../store/gymStore";
const windowElectron = window.electron || null;

/**
 * Shows warnings about database protection and duplicate phone numbers.
 * Re-checked whenever the member or trainer lists change.
 */
const DataWarningsBanner = () => {
  const members = useGymStore((state) => state.members);
  const trainers = useGymStore((state) => state.trainers);
  const [duplicates, setDuplicates] = useState([]);
  const [weakerProtection, setWeakerProtection] = useState(false);

  useEffect(() => {
    if (!windowElectron) return;
    windowElectron.ipcRenderer.invoke("get-data-warnings").then((res) => {
      if (res?.success) {
        setDuplicates(res.data.duplicatePhones);
        setWeakerProtection(res.data.weakerDatabaseProtection);
      }
    });
  }, [members, trainers]);

  if (!weakerProtection && duplicates.length === 0) return null;
  return (
    <div className="mx-8 mt-6 bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-800 space-y-1" role="alert">
      {weakerProtection && (
        <div className="space-y-1">
          <p className="font-black uppercase tracking-wide">Database protection is weaker on this PC</p>
          <p>The fallback key offers no reliable protection for stored data. Use an OS account with working credential storage or contact support.</p>
        </div>
      )}
      {duplicates.length > 0 && (
        <div className="space-y-1">
          <p className="font-black uppercase tracking-wide">Duplicate phone numbers found</p>
          <p>Each number should belong to one person. Edit these records so the numbers are unique:</p>
          <ul className="list-disc pl-5 font-semibold">
            {duplicates.map((d) => (
              <li key={`${d.kind}-${d.phone}`}>
                {d.phone} ({d.kind}s: {d.names})
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default DataWarningsBanner;
