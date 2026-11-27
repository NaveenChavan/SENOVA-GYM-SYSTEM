import { useEffect, useState, useRef } from "react";
import useGymStore from "../store/gymStore";

/**
 * Lazily loads a member's photo. Does nothing until `enabled` (e.g. the avatar
 * scrolled into view) and when the member has no photo.
 */
export default function useMemberPhoto(memberId, hasPhoto, enabled = true) {
  const getMemberPhoto = useGymStore((state) => state.getMemberPhoto);
  const [photo, setPhoto] = useState(null);
  const latestId = useRef(memberId);

  useEffect(() => {
    latestId.current = memberId;
    setPhoto(null);
    if (!hasPhoto || !enabled || memberId === undefined || memberId === null) return undefined;
    let cancelled = false;
    getMemberPhoto(memberId).then((value) => {
      if (!cancelled && latestId.current === memberId) setPhoto(value);
    });
    return () => {
      cancelled = true;
    };
  }, [memberId, hasPhoto, enabled, getMemberPhoto]);

  return photo;
}
