# Apple resubmission — the whole thing, start to finish

1.2.0 build 4 was rejected 15 Aug 2026 under Guideline 2.1, *Information Needed*.
Nothing is wrong with the app. Apple wants the App Review Information section
filled in and a screen recording from a physical device.

Everything below is in the order you do it. Two blanks are marked `<<>>`.

---

## Step 0 — Supabase, before anything else

**Authentication → Providers → Email → turn OFF "Confirm email" → Save.**

Without this, sign-up sends a confirmation mail whose link opens Expo Go:
`signUpWithEmail` in `src/auth-context.tsx` passes no `emailRedirectTo`, so
Supabase falls back to the project Site URL, which is still an `exp://` address
from development. Turning confirmation off makes sign-up return a session
immediately — no email, nothing to break, and it fixes the Android build already
in Play review without shipping an update.

Neither Apple nor Google requires email verification.

---

## Step 1 — Set up the phone

1. TestFlight → **SubOrganizer 1.3.0 (6)** → Install
2. Settings → Control Centre → add **Screen Recording**
3. Turn on **Do Not Disturb**
4. Delete and reinstall SubOrganizer — **do not open it**
5. Settings → General → About → **Software Version** —
   it is `26.5.2` — already filled in below

---

## Step 2 — Values for the take

    Name:     Vansh Sharma
    Email:    vnshhshrma+review2@gmail.com   (bump the number on every retake)
    Password: SubOrg2026shots!

    Netflix   649   Monthly   Entertainment
    Spotify   119   Monthly   Music
    iCloud+   219   Monthly   Utilities

Anything at `vnshhshrma+ANYTHING@gmail.com` arrives in `vnshhshrma@gmail.com`.

**Never sign in with the demo account** (`taskteamprosupport+store@gmail.com`).
The take ends by deleting the account, and Apple needs that login alive.

**A fresh alias every attempt.** A half-finished take leaves the account behind
and the same address will not register twice.

### What the sign-in screen looks like

**Continue with Google**, Sign in with Apple, and a faint **Use email instead**
underneath. The email form is hidden until you tap that. Once open there is a
**Sign in | Create account** toggle at the top — it starts on **Sign in**, which
is why a brand-new address typed there fails with "invalid login credentials".
Tap **Create account** first.

---

## Step 3 — The take

One continuous recording. Portrait. 2–4 minutes. No editing.

1. Start on the iPhone home screen
2. Swipe down, tap **Record**, wait 3 seconds
3. Tap the SubOrganizer icon, let the splash finish
4. Tap **Use email instead**
5. Tap **Create account** on the toggle
6. Name `Vansh Sharma`, email `vnshhshrma+review2@gmail.com`, password `SubOrg2026shots!`
7. Tap the **Create account** button — it goes straight into the app
8. Let the rundown play, then Home. Hold on the empty state for 2 seconds
9. Tap the **Subs** tab
10. Tap **+**. `Netflix`, `649`, Monthly, Entertainment, next renewal about a
    week out. Save
11. Tap **+**. `Spotify`, `119`, Monthly, Music. Save
12. Tap **+**. `iCloud+`, `219`, Monthly, Utilities. Save
13. Tap the Netflix row, show the edit screen, go back
14. Tap the **Home** tab, show the renewals
15. Tap **See all**, scroll the Calendar one month, go back
16. Tap the **Savings** tab, scroll it
17. Tap the **avatar** at the top of Home
18. Tap **Notifications**, let the iOS permission popup appear, tap **Allow**
19. Tap **Gmail**, let the Google consent screen load fully, then cancel
20. Scroll down past Support to Account
21. Tap **Delete account**, confirm, let it finish and drop you to sign-in
22. Wait 3 seconds, stop recording

Step 21 matters most. Apple rejects for a missing deletion flow more than for
anything else on this list, and yours works — show it.

---

## Step 4 — Screenshots, while the phone is still in your hand

Required size **6.7" (1290 x 2796)**. Apple scales down for smaller iPhones, so
one set is enough — `supportsTablet` is off, no iPad sizes needed.

The two live ones carry a `◀ TestFlight` status bar and a mid-scroll crop, and
Apple's own notes cite **Guideline 2.3.3** for it. Retake at least:

1. Home — the monthly total, with the three subscriptions on it
2. The monthly check-in card, mid-question

Nothing cut off, no TestFlight chrome.

---

## Step 5 — Verify the demo account signs in

Sign in as `taskteamprosupport+store@gmail.com` and confirm it opens with sample
subscriptions on Home.

Turning off Confirm email does **not** retroactively confirm an account that was
created but never confirmed. If it fails, create it fresh and add the three
subscriptions from Step 2. A reviewer who cannot sign in is a straight second
rejection, worse than the first.

---

## Step 6 — App Store Connect → App Review Information

App Store Connect → SubOrganizer → **Distribution** → the 1.2.0 version page →
scroll to **App Review Information**.

### Contact Information

    First name:  Vansh
    Last name:   Sharma
    Phone:       <<your phone number, with +91>>
    Email:       taskteamprosupport@gmail.com

### Sign-In Information

Tick **Sign-in required**.

    User name:  taskteamprosupport+store@gmail.com
    Password:   SubOrg2026shots!

### Notes

Paste this whole block. The iOS version is already filled in.

```
DEVICES AND OS TESTED
iPhone SE (2nd generation), iOS 26.5.2 - physical device, via TestFlight. Account creation, Sign in with Apple, adding and editing subscriptions, reminders, the Gmail scan and account deletion were all exercised on the device before submission.

WHAT THE APP DOES, AND FOR WHOM
SubOrganizer is a subscription tracker. It keeps every recurring payment a person has - streaming, music, cloud storage, gym, software - in one place, and shows what renews next, what each costs per month and per year, and what each has cost in total since they started paying.

The problem it solves: recurring charges are individually small and easy to forget, and collectively expensive. People notice them only after the money has gone. SubOrganizer shows the charge before it lands, notifies ahead of the renewal date, and flags when a service raises its price.

Audience: ordinary consumers paying for several digital services. It is not a finance or accounting product. It needs no bank connection, stores no card numbers, and assumes no budgeting knowledge.

HOW TO SET UP AND REACH EVERY FEATURE
Use the demo account in the Sign-In Information fields above. It is pre-populated with sample subscriptions, so every screen has data immediately. No sample files are needed.

Sign-in options: email and password, Sign in with Apple, and Google. All three reach the same app. There is only one account type.

- Home: opens after sign-in, shows upcoming renewals
- Subscriptions tab: the full list. Tap a row to edit, pause or delete
- Add: the "+" button on the Subscriptions tab
- Calendar tab: upcoming charges on a monthly view
- Insights tab: monthly and yearly spend by category
- Gmail scan: Account tab, "Connect Gmail". Optional. The app is fully usable without it. It asks for Google's read-only Gmail scope solely to identify subscription receipts
- Delete account: Account tab, at the bottom. Immediate and irreversible

There is no paid content on iOS. Purchases are unavailable on this platform and the app reports them as unavailable rather than showing a non-working buy button, so there is no purchase or subscription flow to review.

EXTERNAL SERVICES USED
- Supabase: authentication, and the database holding the user's subscription records. HTTPS.
- Sign in with Apple: native authentication.
- Google OAuth (accounts.google.com, oauth2.googleapis.com): sign-in, and authorisation for the Gmail scan.
- Gmail API (gmail.googleapis.com), gmail.readonly scope: read-only. Used only to identify subscription receipts. Messages are parsed on the device and are never stored on our servers.
- open.er-api.com: currency exchange rates for display.
- Clearbit and Google favicon services: service logos. Only a domain name is sent, never user data.
- Local notifications scheduled on the device by iOS. There is no push server.

No AI or machine-learning service is used. Subscription detection is rule-based and runs on the device. No payment processor is used on iOS.

REGIONAL DIFFERENCES
None. The app behaves identically in every region, with no region-gated content or functionality. The only regional element is a user preference: the person chooses Indian Rupees or US Dollars as their primary currency in the Account tab. Any user in any region can pick either.

REGULATED INDUSTRY OR THIRD-PARTY MATERIAL
Not applicable. SubOrganizer is not a financial services product. It does not connect to banks, process payments, hold funds, or give financial advice. It is a personal record-keeping tool: the user tells it what they subscribe to, or lets it read their own email receipts with explicit consent, and it organises that for them. Third-party names and logos appear only as nominative references to the user's own subscriptions.
```

Click **Save**.

---

## Step 7 — Reply to Apple with the video

1. Send the recording to the PC, trim only the dead air at each end
2. App Store Connect → **App Review** → the **Aug 7** submission → open the
   Resolution Center thread
3. **Reply**, attach the video, and send this:

```
Thank you for the review. The App Review Information section has now been completed in full, and a screen recording of the app running on a physical iPhone is attached.

The recording is one continuous take, showing: launch from the home screen, creating an account with email and password, adding three subscriptions by hand, the Home and Calendar views, the savings screen, the notification permission prompt, the Gmail authorisation screen, and account deletion carried out to completion.

The demo account credentials, the devices and OS tested, the app's purpose and audience, setup instructions, the external services used, regional differences and the regulated-industry position are all in the Notes field of App Review Information.

Please let us know if anything further is needed.
```

---

## Step 8 — Ankur

App Store Connect → **Business** → **Agreements** → he accepts the updated
**Developer Program License Agreement**. Only the Account Holder can. A stale
agreement blocks the resubmission right at the end, with a message about the
account rather than the app.

---

## Step 9 — Resubmit

The version page → **Update Review** (or **Submit for Review** if it has reset).

Then it is a queue, and queues take days. Nothing else to do.
