import React, { useEffect, useState } from "react";
import useGymStore from "../../store/gymStore";
const windowElectron = window.electron || null;

/**
 * Shows data problems the owner should fix. Currently: duplicate phone
 * numbers (which also stop the database from enforcing unique numbers).
 * Re-checked whenever the member or trainer lists change.
 */
const DataWarningsBanner = () => {
  const members = useGymStore((state) => state.members);
  const trainers = useGymStore((state) => state.trainers);
  const [duplicates, setDuplicates] = useState([]);

  useEffect(() => {
    if (!windowElectron) return;
    windowElectron.ipcRenderer.invoke("get-data-warnings").then((res) => {
      if (res?.success) setDuplicates(res.data.duplicatePhones);
    });
  }, [members, trainers]);

  if (duplicates.length === 0) return null;
  return (
    <div className="mx-8 mt-6 bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-800 space-y-1" role="alert">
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
  );
};

export default DataWarningsBanner;
