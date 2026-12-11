/**
 * SENOVA Icon Set — Custom SVG icons (Apple SF Symbols style).
 * All icons are 24x24 viewBox, stroke-based, 2px stroke weight.
 * Optimized for 16px, 20px, 24px, 32px display sizes.
 */

import React from 'react';

const createIcon = (paths, defaultSize = 24) => {
  const Icon = React.forwardRef(({ size = defaultSize, className = '', 'aria-hidden': ariaHidden = 'true', ...props }, ref) => (
    <svg
      ref={ref}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={ariaHidden}
      {...props}
    >
      {paths.map((path, i) => (
        <path key={i} d={path} />
      ))}
    </svg>
  ));
  Icon.displayName = 'Icon';
  return Icon;
};

// ─── Navigation / Layout ────────────────────────────────────────────────

export const IconSidebar = createIcon([
  'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  'M4 12h16',
]);
export const IconGrid = createIcon([
  'M3 3h7v7H3z',
  'M14 3h7v7h-7z',
  'M3 14h7v7H3z',
  'M14 14h7v7h-7z',
]);
export const IconList = createIcon([
  'M3 6h18',
  'M3 12h18',
  'M3 18h18',
]);
export const IconChevronLeft = createIcon(['M15 18l-6-6 6-6']);
export const IconChevronRight = createIcon(['M9 18l6-6-6-6']);
export const IconChevronUp = createIcon(['M18 15l-6-6-6 6']);
export const IconChevronDown = createIcon(['M6 9l6 6 6-6']);
export const IconMoreHorizontal = createIcon(['M12 12h.01', 'M19 12h.01', 'M5 12h.01']);
export const IconMoreVertical = createIcon(['M12 5h.01', 'M12 12h.01', 'M12 19h.01']);
export const IconClose = createIcon(['M18 6L6 18', 'M6 6l12 12']);
export const IconMinimize = createIcon(['M5 12h14']);
export const IconMaximize = createIcon(['M8 3H5a2 2 0 0 0-2 2v3', 'M21 8V5a2 2 0 0 0-2-2h-3', 'M3 16v3a2 2 0 0 0 2 2h3', 'M16 21h3a2 2 0 0 0 2-2v-3']);

// ─── General UI ──────────────────────────────────────────────────────────

export const IconSearch = createIcon([
  'M21 21l-6-6',
  'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z',
]);
export const IconFilter = createIcon([
  'M22 3H2',
  'M22 21H2',
  'M10 21V15a2 2 0 0 1 4 0v6',
]);
export const IconSort = createIcon([
  'M3 7h10',
  'M5 11h6',
  'M7 15h2',
  'M17 7l5 5-5 5',
]);
export const IconRefresh = createIcon([
  'M23 4v6h-6',
  'M1 20v-6h6',
  'M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15',
]);
export const IconSettings = createIcon([
  'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z',
  'M12 6a6 6 0 1 1 0 12 6 6 0 0 1 0-12z',
]);
export const IconHome = createIcon([
  'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  'M9 22V12h6v10',
]);
export const IconHelp = createIcon([
  'M11 17a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  'M18 12a6 6 0 0 0-12 0',
  'M12 7v3',
]);
export const IconInfo = createIcon([
  'M13 16h-2v-4h2z',
  'M13 8h.01',
  'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z',
]);
export const IconWarning = createIcon([
  'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z',
  'M12 9v4',
  'M12 17h.01',
]);
export const IconCheck = createIcon(['M20 6L9 17l-5-5']);
export const IconX = createIcon(['M18 6L6 18', 'M6 6l12 12']);
export const IconPlus = createIcon(['M12 5v14', 'M5 12h14']);
export const IconMinus = createIcon(['M5 12h14']);
export const IconEdit = createIcon([
  'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7',
  'M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z',
]);
export const IconTrash = createIcon([
  'M3 6h18',
  'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6',
  'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
]);
export const IconCopy = createIcon([
  'M16 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5',
  'M8 3H3a2 2 0 0 0-2 2v9',
  'M16 3v9',
]);
export const IconDownload = createIcon([
  'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4',
  'M7 10l5 5 5-5',
  'M12 15V3',
]);
export const IconUpload = createIcon([
  'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4',
  'M17 8l-5-5-5 5',
  'M12 12v12',
]);
export const IconPrint = createIcon([
  'M6 9V2h12v7',
  'M6 18h12',
  'M6 14a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-2',
]);
export const IconShare = createIcon([
  'M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8',
  'M16 6l-4-4-4 4',
  'M12 2v10',
]);
export const IconLock = createIcon([
  'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
]);
export const IconUnlock = createIcon([
  'M12 17v5',
  'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  'M9 12a3 3 0 0 0-2.85 2.99',
]);
export const IconEye = createIcon([
  'M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z',
  'M12 18a6 6 0 1 1 0-12 6 6 0 0 1 0 12z',
]);
export const IconEyeOff = createIcon([
  'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24',
  'M1 1l22 22',
]);
export const IconBell = createIcon([
  'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9',
  'M13.73 21a2 2 0 0 1-3.46 0',
]);
export const IconBellOff = createIcon([
  'M13.73 21a2 2 0 0 1-3.46 0',
  'M18.63 13A17.89 17.89 0 0 1 18 8c0 7-3 9-3 9h.13',
  'M6 8a6 6 0 0 0 .68 1.48',
  'M1 1l22 22',
]);
export const IconMenu = createIcon([
  'M3 12h18',
  'M3 6h18',
  'M3 18h18',
]);
export const IconArrowUp = createIcon(['M18 15l-6-6-6 6']);
export const IconArrowDown = createIcon(['M6 9l6 6 6-6']);
export const IconArrowLeft = createIcon(['M19 12H5', 'M12 5l-7 7 7 7']);
export const IconArrowRight = createIcon(['M5 12h14', 'M12 5l7 7-7 7']);
export const IconExternalLink = createIcon([
  'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  'M15 3h6v6',
  'M10 14L21 3',
]);
export const IconLink = createIcon([
  'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71',
  'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
]);

// ─── People / Members ────────────────────────────────────────────────────

export const IconUser = createIcon([
  'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2',
  'M12 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
]);
export const IconUsers = createIcon([
  'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2',
  'M9 7a4 4 0 0 1 8 0 4 4 0 0 1-8 0',
  'M23 21v-2a4 4 0 0 0-3-3.87',
  'M16 3.13a4 4 0 0 1 0 7.75',
]);
export const IconUserPlus = createIcon([
  'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2',
  'M12 5a4 4 0 0 1 4 4',
  'M19 11v6',
  'M16 14h6',
]);
export const IconUserMinus = createIcon([
  'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2',
  'M12 5a4 4 0 0 1 4 4',
  'M16 14h6',
]);
export const IconUserCheck = createIcon([
  'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2',
  'M12 7a4 4 0 0 1 0 8 4 4 0 0 0 0-8z',
  'M22 11l-5 5-2-2',
]);
export const IconUserX = createIcon([
  'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2',
  'M12 7a4 4 0 0 1 0 8 4 4 0 0 0 0-8z',
  'M17 17l-5-5',
  'M12 12l5 5',
]);
export const IconUserCog = createIcon([
  'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2',
  'M12 7a4 4 0 0 1 0 8 4 4 0 0 0 0-8z',
  'M19.5 14.5a3.5 3.5 0 1 1-4.95 4.95',
  'M22 12h-2',
  'M20.8 10.8l-1.4-1.4',
  'M18 10.8l1.4-1.4',
  'M20.8 13.2l-1.4 1.4',
  'M18 13.2l1.4 1.4',
]);
export const IconProfile = createIcon([
  'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2',
  'M12 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
]);
export const IconIdCard = createIcon([
  'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2',
  'M9 7a4 4 0 0 1 8 0 4 4 0 0 1-8 0',
  'M22 21v-2a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v2',
]);
export const IconTeam = createIcon([
  'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2',
  'M9 7a4 4 0 0 1 8 0 4 4 0 0 1-8 0',
  'M23 21v-2a4 4 0 0 0-3-3.87',
  'M16 3.13a4 4 0 0 1 0 7.75',
]);
export const IconTrainer = createIcon([
  'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2',
  'M9 7a4 4 0 0 1 8 0 4 4 0 0 1-8 0',
  'M23 21v-2a4 4 0 0 0-3-3.87',
  'M16 3.13a4 4 0 0 1 0 7.75',
  'M12 2v4',
  'M12 18v4',
  'M4.93 4.93l2.83 2.83',
  'M16.24 16.24l2.83 2.83',
  'M2 12h4',
  'M18 12h4',
  'M4.93 19.07l2.83-2.83',
  'M16.24 7.76l2.83-2.83',
]);

// ─── Fitness / Gym ───────────────────────────────────────────────────────

export const IconDumbbell = createIcon([
  'M7 7l10 10',
  'M17 7l-10 10',
  'M7 7l4 4',
  'M17 7l-4 4',
  'M14 14l3 3',
  'M10 10l-3-3',
]);
export const IconActivity = createIcon([
  'M22 12h-4l-3 9L9 3l-3 9H2',
]);
export const IconHeart = createIcon([
  'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z',
]);
export const IconTarget = createIcon([
  'M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2z',
  'M12 6a6 6 0 0 1 6 6',
  'M12 10a2 2 0 0 1 2 2',
]);
export const IconTrophy = createIcon([
  'M6 9H4.5a2.5 2.5 0 0 1 0-5H6',
  'M18 9h1.5a2.5 2.5 0 0 0 0-5H18',
  'M4 22h16',
  'M10 14.66V17c0 .55-.47.98-.98.98H4.98A.98.98 0 0 1 4 17v-2.34c0-.55.47-.98.98-.98h4.04c.5 0 .98.43.98.98z',
]);
export const IconMedal = createIcon([
  'M12 2a10 10 0 1 0 10 10',
  'M8 14v10',
  'M16 14v10',
  'M12 4v6',
]);
export const IconTimer = createIcon([
  'M12 2v4',
  'M12 18v4',
  'M4.93 4.93l2.83 2.83',
  'M16.24 16.24l2.83 2.83',
  'M2 12h4',
  'M18 12h4',
  'M4.93 19.07l2.83-2.83',
  'M16.24 7.76l2.83-2.83',
]);
export const IconStopwatch = createIcon([
  'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  'M12 6v6l4 2',
]);

// ─── Attendance / Check-in ──────────────────────────────────────────────

export const IconQrCode = createIcon([
  'M3 3h7v7H3z',
  'M14 3h7v7h-7z',
  'M3 14h7v7H3z',
  'M14 14h2v2h-2z',
  'M16 16h2v2h-2z',
  'M20 16h2v2h-2z',
]);
export const IconFingerprint = createIcon([
  'M12 2a10 10 0 0 1 10 10c0 2.76-1.12 5.26-3 7.11a1 1 0 0 1-1.29.29C16.5 18.83 13.76 18 12 18c-1.76 0-4.5.83-6 2.11a1 1 0 1 1-1.29-.29A10 10 0 0 1 12 2z',
  'M12 6a6 6 0 0 0-6 6c0 1.65.72 3.13 2 4.11a1 1 0 0 0 1.29.29C8.5 16.17 10.76 16 12 16c1.24 0 3.5-.17 5-.41a1 1 0 0 0 1.29-.29A6 6 0 0 0 18 12c0-1.65-.72-3.13-2-4.11a1 1 0 0 0-1.29-.29C15.5 7.83 13.24 8 12 8c-1.24 0-3.5.17-5 .41a1 1 0 0 0-1.29.29A6 6 0 0 0 6 12c0 1.65.72 3.13 2 4.11a1 1 0 0 0 1.29.29C8.5 16.17 10.76 16 12 16c1.24 0 3.5-.17 5-.41a1 1 0 0 0 1.29-.29A6 6 0 0 0 18 12c0-1.65-.72-3.13-2-4.11a1 1 0 0 0-1.29-.29C15.5 7.83 13.24 8 12 8z',
]);
export const IconFaceId = createIcon([
  'M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1 5-5z',
  'M12 16a2 2 0 0 0 2-2',
  'M10 14a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2',
]);
export const IconCamera = createIcon([
  'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z',
  'M12 12a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
]);
export const IconVideo = createIcon([
  'M23 9l-7 7-7-7',
  'M17 17l5-5',
  'M2 12l5 5',
]);

// ─── Finance / Payments ──────────────────────────────────────────────────

export const IconCreditCard = createIcon([
  'M2 5h20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
  'M2 11h20',
]);
export const IconWallet = createIcon([
  'M21 12V7H5a2 2 0 0 1 0-4h14v4',
  'M3 5v14a2 2 0 0 0 2 2h16v-4',
]);
export const IconRupee = createIcon([
  'M12 3v18',
  'M19 5c0 7-6 7-6 9',
  'M5 19c0-7 6-7 6-9',
  'M9 9h6',
  'M9 15h6',
]);
export const IconReceipt = createIcon([
  'M4 2v20l2-1 2 1V2z',
  'M14 9H8',
  'M16 13H8',
  'M16 17H8',
  'M10 5v-1h4v1',
]);
export const IconInvoice = createIcon([
  'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z',
  'M16 2v4h-4',
  'M10 9H8',
  'M16 13H8',
  'M16 17H8',
]);
export const IconBanknote = createIcon([
  'M19 5v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z',
  'M9 11h6',
  'M9 15h6',
]);
export const IconPiggyBank = createIcon([
  'M19 21V10a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v11',
  'M2 10v11a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V10',
  'M7 10v6',
  'M12 10v6',
  'M17 10v6',
]);
export const IconCalculator = createIcon([
  'M18 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2z',
  'M12 7v4',
  'M8 11h8',
  'M12 15v4',
  'M8 7h8',
  'M8 19h8',
]);
export const IconPieChart = createIcon([
  'M21.21 15.89A10 10 0 1 1 8 2.83',
  'M22 12A10 10 0 0 0 12 2',
  'M12 2v10h10',
]);

// ─── Reports / Analytics ─────────────────────────────────────────────────

export const IconBarChart = createIcon([
  'M3 3v18h18',
  'M9 17V9',
  'M14 17V5',
  'M19 17v-3',
]);
export const IconLineChart = createIcon([
  'M3 3v18h18',
  'M19 9l-5 5-4-4-3 3',
]);
export const IconTrendingUp = createIcon([
  'M23 6l-7 7-7-7',
  'M17 17l5-5',
  'M2 12l5 5',
]);
export const IconTrendingDown = createIcon([
  'M17 18l-7-7 7-7',
  'M17 7l5 5',
  'M2 7l5-5',
]);
export const IconAreaChart = createIcon([
  'M3 3v18h18',
  'M7 16l3-5 3 3 4-7',
]);
export const IconScatterChart = createIcon([
  'M3 3v18h18',
  'M7 16h.01',
  'M12 11h.01',
  'M17 6h.01',
  'M10 18h.01',
  'M19 14h.01',
]);
export const IconReport = createIcon([
  'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z',
  'M16 2v4h-4',
  'M10 9H8',
  'M16 13H8',
  'M16 17H8',
]);
export const IconClipboard = createIcon([
  'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2',
  'M9 14V8',
  'M15 14V8',
  'M12 18V8',
]);
export const IconFileText = createIcon([
  'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z',
  'M16 2v4h-4',
  'M10 9H8',
  'M16 13H8',
  'M16 17H8',
]);
export const IconFileCsv = createIcon([
  'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z',
  'M16 2v4h-4',
  'M8 10h8',
  'M8 14h8',
  'M10 18h4',
]);
export const IconFilePdf = createIcon([
  'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z',
  'M16 2v4h-4',
  'M8 10h8',
  'M8 14h8',
  'M10 18h4',
  'M8 18h8',
]);
export const IconFolder = createIcon([
  'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h16z',
]);
export const IconDatabase = createIcon([
  'M4 6a11 11 0 0 1 16 0',
  'M4 12a11 11 0 0 1 16 0',
  'M4 18a11 11 0 0 1 16 0',
  'M4 6v12',
  'M20 6v12',
]);
export const IconServer = createIcon([
  'M6 6h12',
  'M6 12h12',
  'M6 18h12',
  'M4 6a2 2 0 0 1-2-2v-1a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2',
  'M4 18a2 2 0 0 1-2-2v-1a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2',
]);
export const IconCloud = createIcon([
  'M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z',
]);
export const IconCloudUpload = createIcon([
  'M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z',
  'M12 16v-6',
  'M9 13l3-3 3 3',
]);
export const IconCloudDownload = createIcon([
  'M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z',
  'M12 8v6',
  'M9 11l3 3 3-3',
]);
export const IconCloudOff = createIcon([
  'M22.61 22.61A5.5 5.5 0 0 1 12 22c-2.47 0-4.66-1.07-6.25-2.7A8 8 0 1 1 22 10h-1.63',
  'M2 2l20 20',
]);

// ─── Communication ──────────────────────────────────────────────────────

export const IconMessageSquare = createIcon([
  'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
]);
export const IconMessageCircle = createIcon([
  'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z',
]);
export const IconMail = createIcon([
  'M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z',
  'M22 6l-10 7L2 6',
]);
export const IconSend = createIcon([
  'M22 2L11 13',
  'M22 2l-7 20-4-9-9-4 20-7z',
]);
export const IconPhone = createIcon([
  'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z',
]);
export const IconPhoneCall = createIcon([
  'M15.05 5A5 5 0 0 1 19 8.95',
  'M15.05 1A9 9 0 0 1 23 8.94',
  'M15.05 18.95A9 9 0 0 0 6.05 1',
  'M15.05 5a15 15 0 0 1 3.95 14.95',
  'M15.05 1a15 15 0 0 1 14.95 3.95',
]);
export const IconPhoneMissed = createIcon([
  'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z',
  'M1 1l22 22',
]);
export const IconWhatsapp = createIcon([
  'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z',
  'M12 19l9.22-9.22a7.5 7.5 0 0 0-1.17-2.56 7.5 7.5 0 0 0-10.09 0 7.5 7.5 0 0 0-1.17 2.56L12 19z',
]);
export const IconEmail = createIcon([
  'M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z',
  'M22 6l-10 7L2 6',
]);

// ─── System / Status ────────────────────────────────────────────────────

export const IconCheckCircle = createIcon([
  'M22 11.08V12a10 10 0 1 1-5.93-9.14',
  'M22 4L12 14.01l-3-3',
]);
export const IconXCircle = createIcon([
  'M22 11.08V12a10 10 0 1 1-5.93-9.14',
  'M15 9l-6 6',
  'M9 9l6 6',
]);
export const IconAlertCircle = createIcon([
  'M22 11.08V12a10 10 0 1 1-5.93-9.14',
  'M12 9v4',
  'M12 17h.01',
]);
export const IconInfoCircle = createIcon([
  'M22 11.08V12a10 10 0 1 1-5.93-9.14',
  'M12 16v-4',
  'M12 8h.01',
]);
export const IconAlertTriangle = createIcon([
  'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z',
  'M12 9v4',
  'M12 17h.01',
]);
export const IconCheckSquare = createIcon([
  'M14 9l2 3-5 5',
  'M21 5V3a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-2',
]);
export const IconRadio = createIcon([
  'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
]);
export const IconToggleOn = createIcon([
  'M23 12a1 1 0 0 0-1-1H2a1 1 0 0 0 0 2h20a1 1 0 0 0 1-1z',
  'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
]);
export const IconToggleOff = createIcon([
  'M23 12a1 1 0 0 0-1-1H2a1 1 0 0 0 0 2h20a1 1 0 0 0 1-1z',
  'M12 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
]);
export const IconPower = createIcon([
  'M18.36 6.64a9 9 0 1 1-12.73 0',
  'M12 2v10',
]);
export const IconWifi = createIcon([
  'M5 12.55a11 11 0 0 1 14.08 0',
  'M1.42 9a16 16 0 0 1 21.16 0',
  'M8.53 16.11a6 6 0 0 1 6.95 0',
  'M12 20h.01',
]);
export const IconWifiOff = createIcon([
  'M5 12.55a11 11 0 0 1 14.08 0',
  'M1.42 9a16 16 0 0 1 21.16 0',
  'M8.53 16.11a6 6 0 0 1 6.95 0',
  'M1 1l22 22',
]);
export const IconBluetooth = createIcon([
  'M7 7L12 12l-5 5',
  'M17 7l-5 5 5 5',
]);
export const IconBattery = createIcon([
  'M12 2a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2h-4z',
  'M8 6h8',
]);
export const IconBatteryCharging = createIcon([
  'M12 2a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2h-4z',
  'M8 6h8',
  'M11 10v4l3-2-3-2v4',
]);

// ─── Time / Calendar ────────────────────────────────────────────────────

export const IconCalendar = createIcon([
  'M8 2v4',
  'M16 2v4',
  'M21 10V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v4',
  'M3 18h18',
  'M9 14h6',
  'M9 18h6',
]);
export const IconCalendarPlus = createIcon([
  'M8 2v4',
  'M16 2v4',
  'M21 10V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v4',
  'M3 18h18',
  'M12 9v6',
  'M9 12h6',
]);
export const IconCalendarMinus = createIcon([
  'M8 2v4',
  'M16 2v4',
  'M21 10V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v4',
  'M3 18h18',
  'M9 12h6',
]);
export const IconCalendarCheck = createIcon([
  'M8 2v4',
  'M16 2v4',
  'M21 10V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v4',
  'M3 18h18',
  'M16 6l-4 4-2-2',
]);
export const IconCalendarX = createIcon([
  'M8 2v4',
  'M16 2v4',
  'M21 10V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v4',
  'M3 18h18',
  'M17 9l-6 6',
  'M11 9l6 6',
]);
export const IconClock = createIcon([
  'M12 6v6l4 2',
  'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z',
]);
export const IconClock1 = createIcon([
  'M12 6v6l4 2',
  'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z',
]);
export const IconClock2 = createIcon([
  'M12 6v6l4 2',
  'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z',
]);
export const IconTimer2 = createIcon([
  'M12 6v6l4 2',
  'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z',
]);
export const IconHourglass = createIcon([
  'M6 2v4',
  'M18 2v4',
  'M6 18v4',
  'M18 18v4',
  'M6 6l12 12',
  'M6 18l12-12',
]);
export const IconHistory = createIcon([
  'M12 8v4l3 3',
  'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z',
  'M12 2a10 10 0 0 0-10 10',
]);
export const IconRotateCcw = createIcon([
  'M1 4v6h6',
  'M3.51 15a9 9 0 1 0 2.13-9.36L1 10',
]);
export const IconRotateCw = createIcon([
  'M23 4v6h-6',
  'M20.49 15a9 9 0 1 1-2.12-9.36L23 10',
]);

// ─── Data / Import Export ────────────────────────────────────────────────

export const IconDatabaseBackup = createIcon([
  'M4 6a11 11 0 0 1 16 0',
  'M4 12a11 11 0 0 1 16 0',
  'M4 18a11 11 0 0 1 16 0',
  'M4 6v12',
  'M20 6v12',
  'M12 2v4',
  'M12 18v4',
]);
export const IconDatabaseRestore = createIcon([
  'M4 6a11 11 0 0 1 16 0',
  'M4 12a11 11 0 0 1 16 0',
  'M4 18a11 11 0 0 1 16 0',
  'M4 6v12',
  'M20 6v12',
  'M12 2v4',
  'M12 18v4',
  'M8 12l4 4 4-4',
]);
export const IconImport = createIcon([
  'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4',
  'M7 10l5 5 5-5',
  'M12 15V3',
]);
export const IconExport = createIcon([
  'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4',
  'M17 8l-5-5-5 5',
  'M12 12v12',
]);
export const IconSync = createIcon([
  'M23 4v6h-6',
  'M1 20v-6h6',
  'M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15',
]);
export const IconSyncOff = createIcon([
  'M23 4v6h-6',
  'M1 20v-6h6',
  'M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15',
  'M1 1l22 22',
]);

// ─── Location / Map ──────────────────────────────────────────────────────

export const IconMapPin = createIcon([
  'M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z',
  'M12 10a3 3 0 0 1 0-6 3 3 0 0 1 0 6z',
]);
export const IconMap = createIcon([
  'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  'M9 22V12h6v10',
]);
export const IconNavigation = createIcon([
  'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  'M9 22V12h6v10',
  'M12 2v4',
  'M12 18v4',
]);
export const IconLocation = createIcon([
  'M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z',
  'M12 10a3 3 0 0 1 0-6 3 3 0 0 1 0 6z',
]);

// ─── Security / Privacy ──────────────────────────────────────────────────

export const IconShield = createIcon([
  'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
]);
export const IconShieldCheck = createIcon([
  'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  'M9 12l2 2 4-4',
]);
export const IconShieldX = createIcon([
  'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  'M9 9l6 6',
  'M15 9l-6 6',
]);
export const IconShieldAlert = createIcon([
  'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  'M12 9v4',
  'M12 17h.01',
]);
export const IconKey = createIcon([
  'M15.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z',
  'M12 15v5',
  'M9 18h6',
]);
export const IconFingerprint2 = createIcon([
  'M12 2a10 10 0 0 1 10 10c0 2.76-1.12 5.26-3 7.11a1 1 0 0 1-1.29.29C16.5 18.83 13.76 18 12 18c-1.76 0-4.5.83-6 2.11a1 1 0 1 1-1.29-.29A10 10 0 0 1 12 2z',
]);
export const IconEye2 = createIcon([
  'M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z',
  'M12 18a6 6 0 1 1 0-12 6 6 0 0 1 0 12z',
]);
export const IconEyeOff2 = createIcon([
  'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24',
  'M1 1l22 22',
]);
export const IconLock2 = createIcon([
  'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
]);
export const IconUnlock2 = createIcon([
  'M12 17v5',
  'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  'M9 12a3 3 0 0 0-2.85 2.99',
]);
export const IconKeyRound = createIcon([
  'M12 20c-5 0-9-4-9-9s4-9 9-9 9 4 9 9-3.5 8-9 8',
  'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
]);
export const IconBiometric = createIcon([
  'M12 2a10 10 0 0 1 10 10c0 2.76-1.12 5.26-3 7.11a1 1 0 0 1-1.29.29C16.5 18.83 13.76 18 12 18c-1.76 0-4.5.83-6 2.11a1 1 0 1 1-1.29-.29A10 10 0 0 1 12 2z',
  'M12 6a6 6 0 0 0-6 6c0 1.65.72 3.13 2 4.11a1 1 0 0 0 1.29.29C8.5 16.17 10.76 16 12 16c1.24 0 3.5-.17 5-.41a1 1 0 0 0 1.29-.29A6 6 0 0 0 18 12c0-1.65-.72-3.13-2-4.11a1 1 0 0 0-1.29-.29C15.5 7.83 13.24 8 12 8c-1.24 0-3.5.17-5 .41a1 1 0 0 0-1.29.29A6 6 0 0 0 6 12c0 1.65.72 3.13 2 4.11a1 1 0 0 0 1.29.29C8.5 16.17 10.76 16 12 16c1.24 0 3.5-.17 5-.41a1 1 0 0 0 1.29-.29A6 6 0 0 0 18 12c0-1.65-.72-3.13-2-4.11a1 1 0 0 0-1.29-.29C15.5 7.83 13.24 8 12 8z',
]);

// ─── Brand / Logo ────────────────────────────────────────────────────────

export const IconSenova = createIcon([
  'M12 2L2 7l10 5 10-5-10-5z',
  'M2 17l10 5 10-5',
  'M2 12l10 5 10-5',
]);
export const IconSenovaFilled = createIcon([
  'M12 2L2 7l10 5 10-5-10-5z',
  'M2 17l10 5 10-5',
  'M2 12l10 5 10-5',
], 32);

// ─── Export all as named exports ────────────────────────────────────────

export const icons = {
  // Navigation
  sidebar: IconSidebar,
  grid: IconGrid,
  list: IconList,
  chevronLeft: IconChevronLeft,
  chevronRight: IconChevronRight,
  chevronUp: IconChevronUp,
  chevronDown: IconChevronDown,
  moreHorizontal: IconMoreHorizontal,
  moreVertical: IconMoreVertical,
  close: IconClose,
  minimize: IconMinimize,
  maximize: IconMaximize,

  // General
  search: IconSearch,
  filter: IconFilter,
  sort: IconSort,
  refresh: IconRefresh,
  settings: IconSettings,
  home: IconHome,
  help: IconHelp,
  info: IconInfo,
  warning: IconWarning,
  check: IconCheck,
  x: IconX,
  plus: IconPlus,
  minus: IconMinus,
  edit: IconEdit,
  trash: IconTrash,
  copy: IconCopy,
  download: IconDownload,
  upload: IconUpload,
  print: IconPrint,
  share: IconShare,
  lock: IconLock,
  unlock: IconUnlock,
  eye: IconEye,
  eyeOff: IconEyeOff,
  bell: IconBell,
  bellOff: IconBellOff,
  menu: IconMenu,
  arrowUp: IconArrowUp,
  arrowDown: IconArrowDown,
  arrowLeft: IconArrowLeft,
  arrowRight: IconArrowRight,
  externalLink: IconExternalLink,
  link: IconLink,

  // People
  user: IconUser,
  users: IconUsers,
  userPlus: IconUserPlus,
  userMinus: IconUserMinus,
  userCheck: IconUserCheck,
  userX: IconUserX,
  userCog: IconUserCog,
  profile: IconProfile,
  idCard: IconIdCard,
  team: IconTeam,
  trainer: IconTrainer,

  // Fitness
  dumbbell: IconDumbbell,
  activity: IconActivity,
  heart: IconHeart,
  target: IconTarget,
  trophy: IconTrophy,
  medal: IconMedal,
  timer: IconTimer,
  stopwatch: IconStopwatch,

  // Attendance
  qrCode: IconQrCode,
  fingerprint: IconFingerprint,
  faceId: IconFaceId,
  camera: IconCamera,
  video: IconVideo,

  // Finance
  creditCard: IconCreditCard,
  wallet: IconWallet,
  rupee: IconRupee,
  receipt: IconReceipt,
  invoice: IconInvoice,
  banknote: IconBanknote,
  piggyBank: IconPiggyBank,
  calculator: IconCalculator,
  pieChart: IconPieChart,

  // Reports
  barChart: IconBarChart,
  lineChart: IconLineChart,
  trendingUp: IconTrendingUp,
  trendingDown: IconTrendingDown,
  areaChart: IconAreaChart,
  scatterChart: IconScatterChart,
  report: IconReport,
  clipboard: IconClipboard,
  fileText: IconFileText,
  fileCsv: IconFileCsv,
  filePdf: IconFilePdf,
  folder: IconFolder,
  database: IconDatabase,
  server: IconServer,
  cloud: IconCloud,
  cloudUpload: IconCloudUpload,
  cloudDownload: IconCloudDownload,
  cloudOff: IconCloudOff,

  // Communication
  messageSquare: IconMessageSquare,
  messageCircle: IconMessageCircle,
  mail: IconMail,
  send: IconSend,
  phone: IconPhone,
  phoneCall: IconPhoneCall,
  phoneMissed: IconPhoneMissed,
  whatsapp: IconWhatsapp,
  email: IconEmail,

  // System
  checkCircle: IconCheckCircle,
  xCircle: IconXCircle,
  alertCircle: IconAlertCircle,
  infoCircle: IconInfoCircle,
  alertTriangle: IconAlertTriangle,
  checkSquare: IconCheckSquare,
  radio: IconRadio,
  toggleOn: IconToggleOn,
  toggleOff: IconToggleOff,
  power: IconPower,
  wifi: IconWifi,
  wifiOff: IconWifiOff,
  bluetooth: IconBluetooth,
  battery: IconBattery,
  batteryCharging: IconBatteryCharging,

  // Time
  calendar: IconCalendar,
  calendarPlus: IconCalendarPlus,
  calendarMinus: IconCalendarMinus,
  calendarCheck: IconCalendarCheck,
  calendarX: IconCalendarX,
  clock: IconClock,
  clock1: IconClock1,
  clock2: IconClock2,
  timer2: IconTimer2,
  hourglass: IconHourglass,
  history: IconHistory,
  rotateCcw: IconRotateCcw,
  rotateCw: IconRotateCw,

  // Data
  databaseBackup: IconDatabaseBackup,
  databaseRestore: IconDatabaseRestore,
  import: IconImport,
  export: IconExport,
  sync: IconSync,
  syncOff: IconSyncOff,

  // Location
  mapPin: IconMapPin,
  map: IconMap,
  navigation: IconNavigation,
  location: IconLocation,

  // Security
  shield: IconShield,
  shieldCheck: IconShieldCheck,
  shieldX: IconShieldX,
  shieldAlert: IconShieldAlert,
  key: IconKey,
  fingerprint2: IconFingerprint2,
  eye2: IconEye2,
  eyeOff2: IconEyeOff2,
  lock2: IconLock2,
  unlock2: IconUnlock2,
  keyRound: IconKeyRound,
  biometric: IconBiometric,

  // Brand
  senova: IconSenova,
  senovaFilled: IconSenovaFilled,
};

export default icons;