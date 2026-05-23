# Store listing copy & metadata

## App name

- **Full name:** GrandHR - HR Management
- **Short name (Play Store):** GrandHR
- **Category:** Business
- **Default language:** English (United States)

## Short description (Play Store — 80 chars max)

> HR for modern workplaces: attendance, leave, payslips, documents — all in one app.

## Full description (Play Store — 4,000 chars max)

```
GrandHR brings your workplace HR into your pocket.

For employees:
• Clock in and out with one tap, view your attendance history.
• Apply for leave, track balances and approval status.
• Access payslips and company documents anywhere, any time.
• Chat with your HR team, raise support tickets, get quick answers from the HR assistant.

For HR administrators:
• Approve leave and manage employee records on the go.
• View live dashboards of attendance and headcount.
• Send announcements and respond to tickets.
• Run everyday HR automations.

Built for teams of any size, from startups to global enterprises.

Security & privacy
• End-to-end encryption in transit (TLS 1.2+).
• Session tokens stored in the device's secure keystore.
• Optional biometric app lock (Face ID / fingerprint).
• Auto sign-out after inactivity.
• No ads. No location tracking. No selling your data.

You will need an account provisioned by your employer. Contact your
HR administrator if you need access.

Questions or feedback? Email support@grandhr.in.
```

## Apple App Store copy

- **Subtitle (30 chars):** HR for modern workplaces
- **Promotional text (170 chars):** Attendance, leave, payslips, documents, and HR chat — everything you need to manage work life, all in one secure B2B workplace app.
- **Keywords (100 chars):** hr,hrms,attendance,leave,payroll,payslip,employee,workplace,workforce,admin,manager,biometric

## Screenshot checklist

Take screenshots on the required reference devices. Use the demo
Company "Acme Corp" with fake data.

- [ ] Login screen (no self-serve option visible for production build).
- [ ] Employee dashboard with clock-in card.
- [ ] Leave apply flow.
- [ ] Leave status history.
- [ ] Payslip viewer.
- [ ] Admin dashboard with approval queue.
- [ ] Settings screen showing Security + Legal + Danger zone.

### Devices (Apple)

- 6.7" iPhone (e.g. iPhone 15 Pro Max) — required.
- 6.1" iPhone (e.g. iPhone 15) — recommended.
- 12.9" iPad Pro (6th gen) — required since we support iPad.

### Devices (Play Store)

- Phone screenshots (at least 2, max 8).
- 7" tablet (optional) — generated via `npm run assets:tablet-screenshots` →
  `assets/play-store/tablet-7in/`.
- 10" tablet (optional) — generated via `npm run assets:tablet-screenshots` →
  `assets/play-store/tablet-10in/`.

## Content rating / questionnaire answers

- **Violence:** none.
- **Sexual content:** none.
- **Profanity:** none.
- **Controlled substances:** none.
- **Gambling:** none.
- **User-generated content:** yes (support tickets, chats). Moderated
  by each Company's HR admin.
- **Shares user location:** no.
- **Digital purchases:** no.
- **Advertising:** no.
- **Target age:** 18+.

Expected IARC rating: **Everyone** / **PEGI 3**.

## Pricing

Free. No in-app purchases. No subscriptions. Sold B2B to employers
outside the stores.

## Support URL

https://grandhr.in/support

## Marketing URL (optional)

https://grandhr.in

## Privacy Policy URL (required)

https://grandhr.in/privacy-policy

## Data deletion URL (Play Store required)

https://grandhr.in/account-deletion

## SDKs declared (Apple "Third-party SDKs" list)

- Expo SDK
- React Native
- `expo-secure-store`
- `expo-local-authentication`
- `@react-navigation/*`
- `axios`
- `zustand`
- `@expo/vector-icons`

All of the above are open-source, do not collect tracking identifiers,
and are used solely to deliver app functionality.
