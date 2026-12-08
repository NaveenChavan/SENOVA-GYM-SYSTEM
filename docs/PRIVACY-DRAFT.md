# Member photo and face matching notice

**DRAFT — owner/lawyer review**

Notice version `draft-2026-12-07.1`

## English

The gym uses a photo and face-matching measurements for attendance. The app stores them on the gym’s computer. You can check in by name or phone instead and ask the gym to export or erase your data.

Erasure removes data from the active database. Existing backups may still contain it until they expire.

Phone photo capture uses unencrypted HTTP. Use only on a private staff network or phone hotspot, not on member Wi-Fi.

The member has read the notice and agrees to photo and face matching.

## हिंदी

जिम हाज़िरी दर्ज करने के लिए आपकी फ़ोटो और चेहरा मिलाने के लिए निकाले गए मापों का उपयोग करता है। ऐप इन्हें जिम के कंप्यूटर पर रखता है। आप नाम या फ़ोन नंबर से भी हाज़िरी दर्ज करा सकते हैं और जिम से अपने डेटा की प्रति माँग सकते हैं या उसे मिटाने के लिए कह सकते हैं।

डेटा मिटाने पर उसे सक्रिय डेटाबेस से हटा दिया जाता है। मौजूदा बैकअप की अवधि पूरी होने तक उनमें आपका डेटा रह सकता है।

फ़ोन से फ़ोटो भेजने में बिना एन्क्रिप्शन वाला HTTP इस्तेमाल होता है। केवल स्टाफ़ के निजी नेटवर्क या फ़ोन हॉटस्पॉट का उपयोग करें। सदस्यों के वाई-फ़ाई का उपयोग न करें।

सदस्य ने यह सूचना पढ़ी है और फ़ोटो लेने तथा चेहरा मिलाने की सहमति दी है।

## ಕನ್ನಡ

ಹಾಜರಾತಿ ದಾಖಲಿಸಲು ಜಿಮ್ ನಿಮ್ಮ ಫೋಟೋ ಮತ್ತು ಮುಖವನ್ನು ಗುರುತಿಸಲು ಬಳಸುವ ಅಳತೆಗಳನ್ನು ಬಳಸುತ್ತದೆ. ಆಪ್ ಅವುಗಳನ್ನು ಜಿಮ್‌ನ ಕಂಪ್ಯೂಟರ್‌ನಲ್ಲಿ ಸಂಗ್ರಹಿಸುತ್ತದೆ. ನೀವು ಹೆಸರು ಅಥವಾ ಫೋನ್ ಸಂಖ್ಯೆಯ ಮೂಲಕವೂ ಹಾಜರಾತಿ ದಾಖಲಿಸಬಹುದು. ನಿಮ್ಮ ಡೇಟಾದ ಪ್ರತಿಯನ್ನು ನೀಡಲು ಅಥವಾ ಅದನ್ನು ಅಳಿಸಲು ಜಿಮ್‌ಗೆ ಕೇಳಬಹುದು.

ಅಳಿಸಿದಾಗ ಡೇಟಾವನ್ನು ಸಕ್ರಿಯ ಡೇಟಾಬೇಸ್‌ನಿಂದ ತೆಗೆದುಹಾಕಲಾಗುತ್ತದೆ. ಈಗಿರುವ ಬ್ಯಾಕಪ್‌ಗಳ ಅವಧಿ ಮುಗಿಯುವವರೆಗೆ ಅವುಗಳಲ್ಲಿ ನಿಮ್ಮ ಡೇಟಾ ಉಳಿದಿರಬಹುದು.

ಫೋನ್‌ನಿಂದ ಫೋಟೋ ಕಳುಹಿಸಲು ಎನ್‌ಕ್ರಿಪ್ಟ್ ಮಾಡದ HTTP ಬಳಸಲಾಗುತ್ತದೆ. ಸಿಬ್ಬಂದಿಯ ಖಾಸಗಿ ನೆಟ್‌ವರ್ಕ್ ಅಥವಾ ಫೋನ್ ಹಾಟ್‌ಸ್ಪಾಟ್ ಮಾತ್ರ ಬಳಸಿ. ಸದಸ್ಯರ ವೈ-ಫೈ ಬಳಸಬೇಡಿ.

ಸದಸ್ಯರು ಈ ಸೂಚನೆಯನ್ನು ಓದಿದ್ದಾರೆ ಮತ್ತು ಫೋಟೋ ತೆಗೆದುಕೊಳ್ಳಲು ಹಾಗೂ ಮುಖವನ್ನು ಹೊಂದಿಸಲು ಒಪ್ಪಿಗೆ ನೀಡಿದ್ದಾರೆ.

## Transport review note

Photo transport is unencrypted HTTP. Encryption is deferred because WebCrypto is unavailable in this insecure browser context and self-signed HTTPS certificates interrupt the phone workflow. Revisit encryption with an approved JavaScript cryptography library.

## Optional application crash reports

Crash reports are off by default. If the Owner enables them, SENOVA can receive a random installation ID, app and OS versions, a standard error description, and sanitized code locations. Reports exclude member details, payment amounts, photos, and face data. The Owner can turn off future reports in Settings.
