# Shop website (static site + Firebase)

## 1. Firebase setup (free tier is enough)
1. console.firebase.google.com > Add project > Add a **Web app** > copy the config into `firebase-config.js`.
2. Build > **Firestore Database** > Create (production mode) > Rules tab > paste `firestore.rules` (make sure the admin email in `admin()` matches your Firebase Auth user) > Publish.
3. Build > **Authentication** > Sign-in method > enable **Email/Password** > Users tab > Add user (your admin email + a strong password).
4. In Authentication > Settings > **Authorized domains**, add your Amplify domain (e.g. `main.xxxx.amplifyapp.com`) once deployed.
5. In `firebase-config.js` set `whatsapp` using digits only with country code (e.g. `919876543210`).

## 2. GitHub + AWS Amplify
1. Push these files to a GitHub repo (`index.html` at the repo root).
2. AWS Amplify > Host web app > GitHub > pick repo and branch. Amplify uses `amplify.yml` to run `npm run build` and publish only `dist/` (keeping `firestore.rules`, `README.md`, and `package.json` off the live site).
3. Open `/admin.html` on your site, log in, add items, banners, and team members. The shop is `/index.html`.

## How orders reach WhatsApp
After the customer confirms name and mobile, the order is saved (admin Dashboard) and a confirmation screen opens with a pre-filled WhatsApp link to your number. The customer taps Send in WhatsApp. Fully automatic delivery (and server-verified order totals/stock) needs a backend function (e.g. Firebase Cloud Functions or AWS Lambda).
