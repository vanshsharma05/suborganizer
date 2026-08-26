# Apple reply — Guideline 2.1, Information Needed (1.2.0 build 4)

Rejected 15 Aug 2026. Nothing is wrong with the app; Apple wants the App Review
Information section filled in. Paste items 2–7 into **App Store Connect → your
app → App Review Information → Notes**, attach the recording, then Resubmit.

**Two blanks you must fill before sending:** the iOS version on your iPhone
(Settings → General → About → Software Version), and the demo account
credentials. Both are marked `<<>>`.

---

## 1. Screen recording — you have to film this

On your iPhone SE (2nd gen). Settings → Control Centre → add **Screen
Recording**, then swipe down and hit record. One continuous take, roughly two
minutes. Do not edit it.

Shot list, in order — Apple explicitly asks for each of these:

1. Start on the home screen and tap the app icon, so the launch is captured
2. **Register a new account** with email and password
3. Sign out, then **sign in again** — and show **Sign in with Apple** as well
4. Add a subscription by hand: name, price, billing cycle, renewal date
5. Show it on Home, then in the Calendar view
6. Set a reminder, and show the **notification permission prompt** when it appears
7. Open Insights to show the spending breakdown
8. Open the Gmail scan screen and show the **Google sign-in consent screen** —
   let it show what access is requested, then continue or cancel
9. Open Account and show **Delete account**, and go through with it

Item 9 matters most. Apple rejects for a missing deletion flow more than for
anything else on this list, and yours works — show it.

---

## 2. Devices and operating systems tested

    iPhone SE (2nd generation), iOS <<your iOS version>> — physical device, via TestFlight.
    Builds were distributed through TestFlight and exercised on the physical device
    before submission, including account creation, Sign in with Apple, adding and
    editing subscriptions, reminders, the Gmail scan, and account deletion.

## 3. Functions and target audience

    SubOrganizer is a subscription tracker. It keeps every recurring payment a
    person has — streaming, music, cloud storage, gym, software — in one place and
    shows what renews next, what each service costs per month and per year, and what
    each has cost in total since they started paying for it.

    The problem it solves: recurring charges are individually small and easy to
    forget, and collectively expensive. People discover them only when the money has
    already gone. SubOrganizer shows the charge before it lands, notifies the user
    ahead of the renewal date, and flags when a service raises its price.

    Target audience: ordinary consumers paying for several digital services. It is
    not a finance or accounting product. It requires no bank connection, stores no
    card numbers, and assumes no budgeting knowledge.

## 4. Setting up and accessing the main features

    Demo account:
      Email:    <<demo email>>
      Password: <<demo password>>

    This account is pre-populated with sample subscriptions, so Home, Calendar and
    Insights all have data on first sign-in. No sample files are needed.

    Sign-in options: email and password, Sign in with Apple, and Google. Any of the
    three reaches the same app; there is only one account type.

    To reach each core feature:
      • Home — opens after sign-in; shows upcoming renewals
      • Subscriptions tab — the full list; tap any row to edit, pause or delete
      • Add — the "+" button on the Subscriptions tab
      • Calendar tab — upcoming charges on a monthly view
      • Insights tab — monthly and yearly spend, broken down by category
      • Gmail scan — Account tab → Connect Gmail. Optional, and the app is fully
        usable without it. It requests Google's read-only Gmail scope purely to
        identify subscription receipts.
      • Delete account — Account tab, at the bottom. Irreversible and immediate.

    There is no paid content on iOS. Purchases are unavailable on this platform and
    the app reports them as unavailable rather than showing a non-functioning buy
    button, so there is no purchase or subscription flow for review.

## 5. External services used

    • Supabase — authentication and the Postgres database that stores the user's
      subscription records. Hosted; the app talks to it over HTTPS.
    • Sign in with Apple — native authentication.
    • Google OAuth (accounts.google.com, oauth2.googleapis.com) — sign-in, and
      authorisation for the Gmail scan.
    • Gmail API (gmail.googleapis.com), gmail.readonly scope — read-only. Used only
      to identify subscription receipts. Message contents are parsed on the device
      and are never stored on our servers.
    • open.er-api.com — currency exchange rates, so amounts can be shown in the
      user's preferred currency.
    • logo.clearbit.com and Google's favicon service — service logos shown next to
      each subscription. No user data is sent; only the service's domain name.
    • Local notifications, scheduled on the device by iOS. There is no push server.

    No AI or machine-learning service is used. Subscription detection is
    rule-based and runs on the device. No payment processor is used on iOS.

## 6. Regional differences

    The app functions identically in all regions. There is no region-gated content
    or functionality.

    The only regional element is currency: the user picks Indian Rupees or US
    Dollars as their primary currency in the Account tab, and amounts are converted
    for display. This is a user preference, not a regional restriction — any user in
    any region can select either.

## 7. Regulated industry / third-party material

    Not applicable. SubOrganizer is not a financial services product. It does not
    connect to banks, does not process payments, does not hold funds, and gives no
    financial advice. It is a personal record-keeping tool: the user tells it what
    they subscribe to, or lets it read their own email receipts with their explicit
    consent, and it organises that information for them.

    Third-party names and logos (Netflix, Spotify and similar) appear only as
    nominative references identifying the user's own subscriptions, and the logos are
    fetched from a public logo service at display time.

---

## Then

1. App Store Connect → App Review Information → paste 2–7 into **Notes**
2. Fill in the demo account fields in that same section
3. Reply to Apple's message, attach the screen recording
4. **Resubmit to App Review**
