# Google Play listing — Card Majlis (draft)

Package `com.cardmajlis.app` · category Games > Card · contact `olexandrvoshchinskiy@gmail.com` ·
privacy policy `https://king-game-cqgd.onrender.com/privacy` · no ads, no in-app purchases, chips have no money value.

Limits: title 30 characters, short description 80, full description 4000.

## Ukrainian (uk)
**Title:** Card Majlis: карткові ігри
**Short:** Кінг, Дурак, Деберц, Тарнеб, Преферанс, 51, Покер, Hearts і пасьянси.
**Full:**
Card Majlis — карткова вітальня для друзів. Вісім настільних ігор: Кінг, Дурак, Деберц, Тарнеб, Преферанс, Сирійська 51, Покер (2–6 гравців) і Hearts, плюс сім пасьянсів.

• Грайте з друзями онлайн за кодом кімнати або з ботами без інтернету.
• Три рівні складності ботів: легкий, звичайний, складний.
• Статистика, рейтинги, досягнення, рівні та косметичні нагороди.
• Голосовий чат між гравцями (за бажанням).
• Темна тема Midnight і класична зелена.

Без реклами. Фішки в покері не мають грошової вартості і не продаються. Акаунт можна видалити просто в застосунку.

## English (en)
**Title:** Card Majlis: Card Games
**Short:** King, Durak, Deberc, Tarneeb, Preferans, 51, Poker, Hearts and solitaires.
**Full:**
Card Majlis is a card lounge for friends. Eight table games: King, Durak, Deberc, Tarneeb, Preferans, Syrian 51, Poker (2–6 players) and Hearts, plus seven solitaires.

• Play online with friends by room code, or against bots with no internet.
• Three bot levels: easy, normal, hard.
• Stats, leaderboards, achievements, levels and cosmetic rewards.
• Optional voice chat between players.
• Midnight dark theme and a classic green one.

No ads. Poker chips have no money value and are never sold. You can delete your account inside the app.

## German (de)
**Title:** Card Majlis: Kartenspiele
**Short:** King, Durak, Deberc, Tarneeb, Preferans, 51, Poker, Hearts und Solitaires.
**Full:**
Card Majlis ist eine Kartenlounge für Freunde. Acht Tischspiele: King, Durak, Deberc, Tarneeb, Preferans, Syrian 51, Poker (2–6 Spieler) und Hearts, dazu sieben Solitaires.

• Online mit Freunden per Raumcode spielen oder offline gegen Bots.
• Drei Bot-Stufen: leicht, normal, schwer.
• Statistiken, Ranglisten, Erfolge, Level und kosmetische Belohnungen.
• Optionaler Sprachchat zwischen Spielern.
• Dunkles Midnight-Design und klassisches Grün.

Keine Werbung. Poker-Chips haben keinen Geldwert und werden nie verkauft. Das Konto lässt sich direkt in der App löschen.

## Arabic (ar)
**Title:** Card Majlis: ألعاب ورق
**Short:** كينغ، دوراك، ديبيرتس، طرنيب، بريفرانس، 51، بوكر، هيرتس وسوليتير.
**Full:**
Card Majlis مجلس ورق للأصدقاء. ثماني ألعاب طاولة: كينغ، دوراك، ديبيرتس، طرنيب، بريفرانس، 51 السوري، بوكر (2–6 لاعبين) وهيرتس، إضافة إلى سبعة أنواع من السوليتير.

• العب أونلاين مع الأصدقاء برمز الغرفة، أو ضد الروبوتات بدون إنترنت.
• ثلاثة مستويات للروبوتات: سهل، عادي، صعب.
• إحصائيات ولوحات صدارة وإنجازات ومستويات ومكافآت شكلية.
• دردشة صوتية اختيارية بين اللاعبين.
• مظهر Midnight الداكن والأخضر الكلاسيكي.

بدون إعلانات. رقاقات البوكر لا قيمة مالية لها ولا تُباع. يمكنك حذف حسابك من داخل التطبيق.

## Data safety answers (must match the app)

| Question | Answer |
|---|---|
| Does the app collect or share user data? | Collects; does not share with third parties for their own use. Processors only: Render (hosting), Google (sign-in), Cloudflare (voice relay). |
| Personal info: email address | Collected, only when signing in with Google; used for the account; required for the account feature, optional for the app. |
| Personal info: name | Collected: the display name the player chooses (and Google profile name on sign-in). |
| Photos | The Google profile picture URL / the chosen emoji avatar; no photos are read from the device. |
| App activity: game stats | Collected: results, stats, leaderboards, levels, achievements, friends (by friend code), poker play chips. |
| User IDs | Collected: an internal account id, or an anonymous guest key for a guest profile. |
| Audio | Voice chat is peer-to-peer (WebRTC; a Cloudflare relay only when needed). Not recorded, not stored. Microphone is asked only when the player turns voice on. |
| Location, contacts, financial, health, messages stored | Not collected. Room chat lives in server memory only while the room exists and is never written to the database. |
| Advertising / analytics | None: no ads, no analytics SDKs, no tracking. |
| Encrypted in transit | Yes (HTTPS / WSS). |
| Can users request data deletion? | Yes, in the app: Profile > Delete account (also described in the privacy policy). |

## Content rating questionnaire (expected answers)

- Violence, sexual content, profanity, controlled substances: none.
- Gambling: card games with virtual chips that have no money value, are never sold and cannot be cashed out; no real-money gambling. Answer "simulated gambling: no real-money prizes" where the form asks.
- User interaction: yes (room chat, voice, friends); players can report/ignore through the admin feedback form.
- Shares location: no. Digital purchases: none.
- Target audience: 13+ (not designed for children).

## Owner-only steps
Play Console developer identity/verification, app signing enrolment (upload the `.aab` from `CardMajlisKeys/builds/`), the Play App-Signing SHA-256 into `ANDROID_CERT_SHA256` on Render, screenshots and the feature graphic.
