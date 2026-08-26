# Play production access — answers for Ankur

**Who does this:** Ankur Gupta (Account Holder). Vansh cannot open this form.

**Where:**
1. Go to https://play.google.com/console
2. Sign in as the account holder
3. Open the app **SubOrganizer: Subscriptions**
4. On **Dashboard**, scroll to **Production**
5. Click **Apply for production**

There are three steps and nine questions. **Every text box is limited to 300
characters** — the answers below are already inside that limit, so paste each
one whole and do not add to it.

---

## Step 1 — About your closed test

**Q1. How did you recruit users for your closed test?**

We used a paid testing provider, Testers Community, to recruit 15 testers across a range of Android devices and OS versions. They were asked to use SubOrganizer as a real subscription tracker with their own data, rather than follow a script.

**Q2. How easy was it to recruit testers for your app?**

    Select: Easy

**Q3. Describe the engagement you received from testers during your closed test**

All 15 testers stayed opted in for the full run and used the app on real devices. They added their own subscriptions, set reminders and browsed the calendar and spending screens, which is how we expect a real user to behave. They returned a written findings report.

**Q4. Provide a summary of the feedback that you received from testers. Include how you collected the feedback.**

Collected through the provider's written report and direct messages. Testers hit no crashes and confirmed features worked across devices. Their requests were a keyword-rich store description, a first-run walkthrough, an in-app rate button, and dark mode.

Then click **Next**.

---

## Step 2 — About your app

**Q5. Who is the intended audience of your app?**

People paying for several recurring services who have lost track of what renews, when, and what it now costs. Ordinary consumers rather than finance professionals: the app needs no bank connection and assumes no budgeting knowledge.

**Q6. Describe how your app provides value to users**

It puts every subscription, its renewal date and real monthly cost on one screen, warns before a charge lands, flags price rises, and shows what each service has cost to date. An optional Gmail scan finds subscriptions from receipts so nothing must be typed by hand.

**Q7. How many installs do you expect your app to have in your first year?**

    Select: 0 - 10K

Then click **Next**.

---

## Step 3 — Your production readiness

**Q8. What changes did you make to your app based on what you learned during your closed test?**

Renewal dates disagreed between screens, and billing days drifted earlier after February; both fixed. Delete, pause, reminders and restore now report failures instead of silently doing nothing. A retry could duplicate a subscription; fixed. Text contrast corrected. Store listing rewritten.

**Q9. How did you decide that your app is ready for production?**

The full 14-day test completed with 15 testers on real devices, with no crashes and no functional defects. We also ran a file-by-file audit and fixed every defect it found. The app carries 428 automated tests, all passing, with type and lint checks clean.

**Q10. What did you do differently this time?** *(only appears on a repeat application — skip it if you do not see it)*

We treated the closed test as time to fix things rather than a box to tick. Thirty-three changes shipped during the window, most of them defects testers could not hit because they only appear on particular dates or when the network fails.

Then **Submit**.

---

## Notes

- Google reviews the application itself. It is not instant; expect several days.
- Nothing here changes the app or the testers. It is a form.
- Every answer above is factually true as of today. Please do not embellish
  them — Google can check the app and the store listing against what is claimed.
