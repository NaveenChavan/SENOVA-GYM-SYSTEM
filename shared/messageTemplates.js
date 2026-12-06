import { buildBillMessage, buildChurnMessage, buildReminderMessage } from "./reminders.js";

export const MESSAGE_LANGUAGES = ["en", "hi", "kn"];

const hindi = {
  bill: (v) => `नमस्ते ${v.name}, ${v.gymName} में आपका पंजीकरण हो गया है। योजना: ${v.plan}। प्राप्त राशि: ₹${v.amountPaid}। बकाया: ₹${v.amountPending}। सदस्यता ${v.expiryDate} तक मान्य है।`,
  dues_reminder: (v) => `नमस्ते ${v.name}, ${v.gymName} में आपकी ${v.plan} योजना पर ₹${v.amountPending} बकाया है। सदस्यता ${v.expiryDate} तक मान्य है। कृपया भुगतान के लिए रिसेप्शन से संपर्क करें।`,
  reminder_upcoming: (v) => `नमस्ते ${v.name}, ${v.gymName} की आपकी ${v.plan} सदस्यता ${v.expiryDate} को समाप्त होगी। नवीनीकरण के लिए रिसेप्शन से संपर्क करें।`,
  reminder_due: (v) => `नमस्ते ${v.name}, ${v.gymName} की आपकी ${v.plan} सदस्यता आज, ${v.expiryDate}, समाप्त हो रही है। नवीनीकरण के लिए रिसेप्शन से संपर्क करें।`,
  reminder_overdue: (v) => `नमस्ते ${v.name}, ${v.gymName} की आपकी ${v.plan} सदस्यता ${v.expiryDate} को समाप्त हो गई। नवीनीकरण और बकाया भुगतान के लिए रिसेप्शन से संपर्क करें।`,
  welcome: (v) => `नमस्ते ${v.name}, ${v.gymName} में आपका स्वागत है। किसी भी मदद के लिए रिसेप्शन से संपर्क करें।`,
  churn: (v) => `नमस्ते ${v.name}, ${v.gymName} की ओर से शुभकामनाएँ। जिम में अपनी अगली मुलाक़ात की योजना बनाने में मदद चाहिए, तो हमें जवाब भेजें।`,
  owner_summary: (v) => summary(v, ["मालिक के लिए दैनिक सारांश", "हाज़िरी", "शुद्ध वसूली", "कल समाप्त होने वाली सदस्यताएँ", "बकाया", "बैकअप"],
    { failed: "पिछला स्वचालित बैकअप विफल रहा", off: "स्वचालित बैकअप बंद है", never: "कोई स्वचालित बैकअप दर्ज नहीं है" }),
};

const kannada = {
  bill: (v) => `ನಮಸ್ಕಾರ ${v.name}, ${v.gymName}ನಲ್ಲಿ ನಿಮ್ಮ ನೋಂದಣಿ ಪೂರ್ಣಗೊಂಡಿದೆ. ಯೋಜನೆ: ${v.plan}. ಪಡೆದ ಮೊತ್ತ: ₹${v.amountPaid}. ಬಾಕಿ: ₹${v.amountPending}. ಸದಸ್ಯತ್ವ ${v.expiryDate}ರವರೆಗೆ ಮಾನ್ಯವಾಗಿದೆ.`,
  dues_reminder: (v) => `ನಮಸ್ಕಾರ ${v.name}, ${v.gymName}ನಲ್ಲಿ ನಿಮ್ಮ ${v.plan} ಯೋಜನೆಗೆ ₹${v.amountPending} ಬಾಕಿ ಇದೆ. ಸದಸ್ಯತ್ವ ${v.expiryDate}ರವರೆಗೆ ಮಾನ್ಯವಾಗಿದೆ. ಪಾವತಿಗಾಗಿ ಸ್ವಾಗತ ಕೌಂಟರ್ ಸಂಪರ್ಕಿಸಿ.`,
  reminder_upcoming: (v) => `ನಮಸ್ಕಾರ ${v.name}, ${v.gymName}ನ ನಿಮ್ಮ ${v.plan} ಸದಸ್ಯತ್ವ ${v.expiryDate}ರಂದು ಮುಗಿಯುತ್ತದೆ. ನವೀಕರಿಸಲು ಸ್ವಾಗತ ಕೌಂಟರ್ ಸಂಪರ್ಕಿಸಿ.`,
  reminder_due: (v) => `ನಮಸ್ಕಾರ ${v.name}, ${v.gymName}ನ ನಿಮ್ಮ ${v.plan} ಸದಸ್ಯತ್ವ ಇಂದು (${v.expiryDate}) ಮುಗಿಯುತ್ತದೆ. ನವೀಕರಿಸಲು ಸ್ವಾಗತ ಕೌಂಟರ್ ಸಂಪರ್ಕಿಸಿ.`,
  reminder_overdue: (v) => `ನಮಸ್ಕಾರ ${v.name}, ${v.gymName}ನ ನಿಮ್ಮ ${v.plan} ಸದಸ್ಯತ್ವ ${v.expiryDate}ರಂದು ಮುಗಿದಿದೆ. ನವೀಕರಣ ಮತ್ತು ಬಾಕಿ ಪಾವತಿಗಾಗಿ ಸ್ವಾಗತ ಕೌಂಟರ್ ಸಂಪರ್ಕಿಸಿ.`,
  welcome: (v) => `ನಮಸ್ಕಾರ ${v.name}, ${v.gymName}ಗೆ ಸ್ವಾಗತ. ಸಹಾಯಕ್ಕಾಗಿ ಸ್ವಾಗತ ಕೌಂಟರ್ ಸಂಪರ್ಕಿಸಿ.`,
  churn: (v) => `ನಮಸ್ಕಾರ ${v.name}, ಇದು ${v.gymName}. ನಿಮ್ಮ ಮುಂದಿನ ಭೇಟಿಗೆ ಸಹಾಯ ಬೇಕಿದ್ದರೆ ದಯವಿಟ್ಟು ಪ್ರತ್ಯುತ್ತರಿಸಿ.`,
  owner_summary: (v) => summary(v, ["ಮಾಲೀಕರ ದೈನಂದಿನ ಸಾರಾಂಶ", "ಹಾಜರಾತಿ", "ನಿವ್ವಳ ಸಂಗ್ರಹ", "ನಾಳೆ ಮುಗಿಯುವ ಸದಸ್ಯತ್ವಗಳು", "ಬಾಕಿ", "ಬ್ಯಾಕಪ್"],
    { failed: "ಕೊನೆಯ ಸ್ವಯಂಚಾಲಿತ ಬ್ಯಾಕಪ್ ವಿಫಲವಾಗಿದೆ", off: "ಸ್ವಯಂಚಾಲಿತ ಬ್ಯಾಕಪ್ ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ", never: "ಸ್ವಯಂಚಾಲಿತ ಬ್ಯಾಕಪ್ ದಾಖಲಾಗಿಲ್ಲ" }),
};

const english = {
  bill: (v) => buildBillMessage({ ...v, type: "bill" }, v.issuedOn),
  dues_reminder: (v) => buildBillMessage({ ...v, type: "reminder" }, v.issuedOn),
  reminder_upcoming: (v) => buildReminderMessage("upcoming", v, v.gymName, v.gymPhone),
  reminder_due: (v) => buildReminderMessage("due_today", v, v.gymName, v.gymPhone),
  reminder_overdue: (v) => buildReminderMessage("overdue", v, v.gymName, v.gymPhone),
  welcome: (v) => `Hi ${v.name}, welcome to ${v.gymName}. Ask the front desk if you’d like help getting started.`,
  churn: (v) => buildChurnMessage(v.name, v.gymName),
  owner_summary: (v) => summary(v, ["Owner daily summary", "Check-ins", "Net collection", "Expiring tomorrow", "Pending dues", "Backup"],
    { failed: "Last automatic backup failed", off: "Automatic backup is off", never: "No automatic backup recorded" }),
};

function summary(v, labels, backupStatus) {
  const { date, checkIns, net, expiring, dues, backup, backupDate } = v;
  return [
    `${labels[0]} · ${date}`,
    `${labels[1]}: ${checkIns}`,
    `${labels[2]}: ₹${net.toFixed(2)}`,
    `${labels[3]}: ${expiring}`,
    `${labels[4]}: ₹${dues.toFixed(2)}`,
    `${labels[5]}: ${backup === "success" ? backupDate : backupStatus[backup]}`,
  ].join("\n");
}

// Hindi and Kannada are drafts pending native-speaker review.
const REGISTRY = { en: english, hi: hindi, kn: kannada };
export const MESSAGE_TEMPLATE_KEYS = Object.keys(english);

export function templateForExpiryStage(stage) {
  if (stage === "upcoming") return "reminder_upcoming";
  return stage === "due_today" ? "reminder_due" : "reminder_overdue";
}

export function renderMessageTemplate(key, language, variables) {
  if (!MESSAGE_TEMPLATE_KEYS.includes(key)) throw new Error("Unknown message template.");
  const selected = MESSAGE_LANGUAGES.includes(language) ? language : "en";
  return REGISTRY[selected][key]({ ...variables, gymName: variables.gymName || "Your Gym" });
}
