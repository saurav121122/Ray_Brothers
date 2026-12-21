# Shop website (static site + Firebase)

## 1. Firebase setup (free tier is enough)
1. console.firebase.google.com > Add project > Add a **Web app** > copy the config into `firebase-config.js`.
2. Build > **Firestore Database** > Create (production mode) > Rules tab > paste `firestore.rules` (set your admin email) > Publish.
3. Build > **Authentication** > Sign-in method > enable **Email/Password** > Users tab > Add user (your admin email + a strong password).
4. In Authentication > Settings > **Authorized domains**, add your Amplify domain (e.g. `main.xxxx.amplifyapp.com`) once deployed.
5. In `firebase-config.js` set `adminEmail` (same as step 3) and `whatsapp` (e.g. `919876543210`).

## 2. GitHub + AWS Amplify
1. Upload all these files to a GitHub repo (index.html at the repo root).
2. AWS Amplify > Host web app > GitHub > pick repo and branch > Next. No build command or build folder is needed (plain static files). Deploy.
3. Open `/admin.html` on your site, log in, add items. The shop is `/index.html`.

## How orders reach WhatsApp
After the customer confirms name and mobile, the order is saved (admin Dashboard) and WhatsApp opens with the order text pre-filled to YOUR number. The customer must tap Send. Fully automatic delivery needs the WhatsApp Business Cloud API plus a small server function (e.g. AWS Lambda).
