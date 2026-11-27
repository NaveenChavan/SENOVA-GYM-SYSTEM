import React, { useEffect, useRef, useState } from "react";
import useMemberPhoto from "../../hooks/useMemberPhoto";

const AVATAR_COLORS = [
  "bg-blue-50 text-blue-600",
  "bg-purple-50 text-purple-600",
  "bg-amber-50 text-amber-600",
  "bg-rose-50 text-rose-600",
  "bg-emerald-50 text-emerald-600",
  "bg-cyan-50 text-cyan-600",
];

/**
 * Member photo (loaded lazily, only once the avatar is on screen) with an
 * initial-letter fallback. The member list no longer carries photo data,
 * so this fetches it through the store's photo cache.
 */
const MemberAvatar = ({ memberId, hasPhoto, name, className = "" }) => {
  const ref = useRef(null);
  const [visible, setVisible] = useState(typeof IntersectionObserver === "undefined");
  const photo = useMemberPhoto(memberId, hasPhoto, visible);

  useEffect(() => {
    if (visible || !ref.current) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [visible]);

  if (photo) {
    return (
      <img
        ref={ref}
        src={photo}
        alt={`${name || "Member"} photo`}
        className={`${className} object-cover rounded-full border border-slate-200 bg-slate-100`}
      />
    );
  }
  const letter = name ? name.trim().charAt(0).toUpperCase() : "M";
  const color = AVATAR_COLORS[letter.charCodeAt(0) % AVATAR_COLORS.length];
  return (
    <div
      ref={ref}
      className={`${className} rounded-full flex items-center justify-center font-black shadow-inner ${color}`}
      aria-hidden="true"
    >
      {letter}
    </div>
  );
};

export default MemberAvatar;
