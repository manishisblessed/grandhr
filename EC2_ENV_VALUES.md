# Where to Get Backend .env Values (EC2) — MongoDB

GrandHR backend uses **MongoDB only** (Prisma + MongoDB). No Supabase.

---

## 1. DATABASE_URL

**Source:** Your MongoDB instance (local or Atlas).

**Format:** Must start with `mongodb://` or `mongodb+srv://` and **include the database name** (e.g. `/grandhr`).

**Local MongoDB:**
```env
DATABASE_URL="mongodb://localhost:27017/grandhr"
```

**MongoDB Atlas (cloud):**
1. Go to [cloud.mongodb.com](https://cloud.mongodb.com) → your project.
2. **Database** → **Connect** → **Drivers** (or **Connect your application**).
3. Copy the connection string. It looks like:
   ```text
   mongodb+srv://<username>:<password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority
   ```
4. Replace `<username>` and `<password>` with your DB user and password.
5. **Add the database name** before the `?` (required for Prisma):
   ```text
   mongodb+srv://<username>:<password>@cluster0.xxxxx.mongodb.net/grandhr?retryWrites=true&w=majority
   ```

**Example (replace placeholders with your Atlas credentials — do not commit real values):**
```env
DATABASE_URL="mongodb+srv://<YOUR_ATLAS_USER>:<YOUR_ATLAS_PASSWORD>@cluster0.xxxxx.mongodb.net/grandhr?retryWrites=true&w=majority"
```

**Important:** The path `/grandhr` (or your chosen DB name) is required. Without it the backend can fail.

---

## 2. JWT_SECRET

**Source:** You create it — a long random string for signing login tokens.

**On EC2 or Git Bash:**
```bash
openssl rand -base64 32
```
Use the output as `JWT_SECRET`. Don’t use a simple word or your name.

**Example:**
```env
JWT_SECRET="<paste-output-of-openssl-rand-base64-32>"
```

---

## 3. JWT_EXPIRES_IN

**Source:** Literal value. How long login tokens are valid.

**Use:**
```env
JWT_EXPIRES_IN=7d
```
(`7d` = 7 days. You can use `24h`, `30d`, etc.)

---

## 4. PORT

**Source:** Literal. Port the backend listens on.

**Use:**
```env
PORT=5000
```

---

## 5. CORS_ORIGIN

**Source:** The URL where users open your **frontend** in the browser.

- **Same EC2, frontend on port 3000:**  
  `http://YOUR_EC2_PUBLIC_IP:3000`
- **With a domain later:**  
  `https://yourdomain.com`

**Get EC2 public IP:** AWS Console → EC2 → Instances → your instance → **Public IPv4 address**. Or on the server: `curl -s http://checkip.amazonaws.com`.

**Example:**
```env
CORS_ORIGIN=http://YOUR_EC2_PUBLIC_IP:3000
```

---

## 6. NODE_ENV

**Source:** Literal.

**Use:**
```env
NODE_ENV=production
```

---

## Full .env example (EC2, MongoDB)

Use your real values only in the server `.env` file — never commit them.

```env
DATABASE_URL="mongodb+srv://<YOUR_ATLAS_USER>:<YOUR_ATLAS_PASSWORD>@cluster0.xxxxx.mongodb.net/grandhr?retryWrites=true&w=majority"
JWT_SECRET="your-32-char-random-string-from-openssl-rand"
JWT_EXPIRES_IN=7d
PORT=5000
CORS_ORIGIN=http://YOUR_EC2_PUBLIC_IP:3000
NODE_ENV=production
```

**Checklist:**
- [ ] `DATABASE_URL` starts with `mongodb://` or `mongodb+srv://` and includes `/grandhr` (or your DB name).
- [ ] `JWT_SECRET` is a long random value (e.g. from `openssl rand -base64 32`).
- [ ] `CORS_ORIGIN` is the exact URL of your frontend (e.g. `http://<EC2-IP>:3000`).

After editing, restart the backend (`npm start` or PM2).

---

## 7. Razorpay (billing — P2)

**Source:** Razorpay Dashboard → Settings → API Keys, and Settings → Webhooks.

```env
RAZORPAY_KEY_ID=rzp_live_xxxxxxxx
RAZORPAY_KEY_SECRET=<key secret shown once at key creation>
RAZORPAY_WEBHOOK_SECRET=<secret you set when creating the webhook>
# Optional: inbox for the public contact form (defaults to EMAIL_FROM/SMTP user)
SUPPORT_EMAIL=support@grandhr.in
```

**Webhook setup (Razorpay Dashboard → Webhooks → Add):**
- URL: `https://api.grandhr.in/api/payments/webhook`
- Active events: `payment.captured`, `order.paid`, `payment.failed`
- Secret: the same value as `RAZORPAY_WEBHOOK_SECRET`

Without `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` the checkout endpoints return
503 and the rest of the app works normally (trials/manual subscriptions).

---

## 8. WhatsApp notifications (optional — P4)

**Source:** Meta for Developers → your app → WhatsApp → API Setup
(developers.facebook.com → create a Business-type app, add the WhatsApp product).

```env
# Permanent access token (create a System User in Meta Business Settings,
# assign the WhatsApp app, generate a token with whatsapp_business_messaging).
WHATSAPP_ACCESS_TOKEN=<system-user access token>
# "Phone number ID" shown on WhatsApp → API Setup (NOT the phone number itself)
WHATSAPP_PHONE_NUMBER_ID=<numeric id>
```

Both must be set for the channel to turn on; otherwise WhatsApp sending is
skipped silently and in-app + email notifications work as before.

**Caveats:**
- Free-form text messages only reach a user inside the 24-hour customer-service
  window (i.e. after they have messaged your WhatsApp number). For cold
  notifications you need pre-approved template messages — not implemented yet.
- Employees must have a phone number on their profile (10-digit Indian numbers
  are auto-prefixed with +91).
- Get employee consent before messaging their personal WhatsApp.
