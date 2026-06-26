# 🏋️ FitFlex — Health & Wellness Tracker
### AI Meal Planning · Live Nutrition Data · Workout Logging · Progress Dashboard

![HTML](https://img.shields.io/badge/Frontend-HTML%2FCSS%2FJS-orange?style=for-the-badge&logo=html5&logoColor=white)
![Node.js](https://img.shields.io/badge/Backend-Node.js%2018%2B-green?style=for-the-badge&logo=nodedotjs&logoColor=white)
![MongoDB](https://img.shields.io/badge/Database-MongoDB-brightgreen?style=for-the-badge&logo=mongodb&logoColor=white)
![Netlify](https://img.shields.io/badge/Deployed-Netlify-00C7B7?style=for-the-badge&logo=netlify&logoColor=white)
![Groq](https://img.shields.io/badge/AI-Groq%20LLaMA%203.3-F55036?style=for-the-badge&logo=groq&logoColor=white)
![Gemini](https://img.shields.io/badge/AI%20Fallback-Google%20Gemini-4285F4?style=for-the-badge&logo=google&logoColor=white)

## 📌 Overview

**FitFlex is a full-stack health and wellness web app** — built to replace the spreadsheets, generic calorie apps, and disconnected tools most people cobble together to manage their fitness.

It connects five core features under one account: a live nutrition-backed calorie tracker, an AI meal planner powered by Groq (Llama 3.3 70B) with Google Gemini as fallback, a searchable exercise library with workout logging, a progress dashboard with trend charts, and a smart profile that auto-calculates your TDEE and adjusts calorie targets based on your goal.

Deployed on Netlify with a serverless backend (Netlify Functions) and MongoDB Atlas for persistence.

---

## 🚀 Features

### 1. 🍽️ Calorie Tracker (USDA FoodData Central + AI)
Log meals by describing them in plain language — the tracker queries a live nutrition API to look up calories and macros for what you ate.

- **Natural-language search:** type `"2 boiled eggs and a cup of rice"` and the analyzer breaks it into individual food items
- **Live autocomplete** as you type, pulling real food names from the database
- **Per-meal organisation:** entries are bucketed into Breakfast, Lunch, Snacks, and Dinner
- **Macro breakdown:** each entry shows calories, protein, carbs, and fat
- **Goal-adjusted daily target:** the remaining-calorie counter isn't just your raw TDEE — it subtracts 500 kcal for weight loss goals and adds 300 kcal for muscle gain goals automatically
- Powered by a 3-layer pipeline: USDA FoodData Central (Layer 1) → Groq AI / Llama 3.3 70B for Indian home-cooked dishes (Layer 2) → Google Gemini fallback (Layer 3). Works great for Indian home cooking too. Be specific about quantity for best results.

### 2. 🤖 AI Meal Planner (Groq LLama)
Generate a full multi-day meal plan tailored to your macros, cuisine preference, dietary restrictions, and fitness goal — in one click.

| Parameter | Options |
| :--- | :--- |
| **Cuisine** | Indian, South Indian, North Indian, Western, Mediterranean, East Asian, Middle Eastern, Mexican |
| **Diet type** | Balanced, Vegetarian, Vegan, Keto, High-protein, Mediterranean |
| **Goal** | Weight loss, Maintenance, Muscle gain |
| **Days** | 1 – 7 |
| **Meals/day** | 2 – 6 |
| **Allergies/dislikes** | Free-text, comma-separated |

Additional features:
- **Real dish names** — produces actual meals (Chicken Tikka Masala, Oats Upma), not generic ingredient lists
- **Per-day calorie and macro totals** shown inline
- **Meal swapping** — click the × on any meal to get AI-generated replacement suggestions; or type a custom swap and get live nutritional info for it
- **Grocery list** auto-generated from the entire plan, organised by ingredient
- Daily calorie target is pre-filled from your TDEE profile
- AI disclaimer shown prominently — values are estimates, not medical advice

### 3. 🏋️ Workout Tracker
Build a session from a real exercise library, log it, and review your history.

- **Exercise library** sourced from a backend API — searchable by name and filterable by category (Strength, Cardio, Stretching, Plyometrics, Calisthenics, Olympic Weightlifting)
- **Smart session form:** strength exercises show sets/reps/weight fields; cardio exercises switch to duration/distance/speed fields automatically
- **Auto-estimated calorie burn** calculated from workout duration and your body weight (fetched from your profile), editable before logging
- **Workout history** panel shows recent sessions with exercise list and calorie burn summary
- **Weekly summary** pulled into the dashboard: sessions logged this week + total estimated calories burned

### 4. 📊 Progress Dashboard
A single-view overview of your key health metrics and trends.

- **Vitals strip:** current weight, BMI, daily TDEE, and today's calorie intake — all loaded live from the database
- **Weight + BMI trend chart:** dual-axis line chart (Chart.js) over up to 60 logged entries
- **Calorie intake chart:** 14-day bar chart of daily intake pulled from the food log
- **Quick weight log:** add today's weight directly from the dashboard without going to the profile page
- **Workout summary card:** this-week session count and estimated calories burned

### 5. 👤 Smart Profile
Your profile isn't just a settings page — it powers the calculations across every other tool.

- Stores: name, email, age, gender, height, weight, activity level, fitness goal
- **Live BMI preview** shown as you type height and weight, with interpretation (Underweight / Normal / Overweight / Obese)
- **TDEE auto-calculation** using Mifflin-St Jeor BMR × activity multiplier, updating everywhere on save
- Saving the profile **automatically logs today's weight** to the progress chart — no duplicate entry needed
- Email is read-only after account creation to prevent identity conflicts

### 6. 🔐 Auth System (JWT + bcrypt)
- **Sign-up** collects name, email, age, gender, and a strong password (enforced: uppercase + lowercase + digit + special character, 8+ chars)
- Passwords hashed server-side with bcrypt before storage
- **JWT tokens** stored in `localStorage`; every API call is authenticated via `Authorization: Bearer` header
- `auth-nav.js` shared across all pages: dynamically shows Login/Sign Up vs. the user's name + Logout depending on session state
- The hero CTA on the home page switches from "Get started free" to "Go to your dashboard" when a token is detected

---

## 🗂️ Project Structure

```text
Fitflex-App/
├── home_page.html          ← Landing page with feature overview
├── login_page.html         ← Login form (JWT auth)
├── signup_page.html        ← Registration form
├── dashboard.html          ← Progress dashboard (weight/BMI/calorie charts)
├── calorie-tracker.html    ← Daily food log with USDA nutrition lookup
├── Ver1.html               ← AI Meal Planner (Groq-powered)
├── workout.html            ← Exercise library + session builder + history
├── edit_profile.html       ← User profile, TDEE settings, BMI preview
├── css/
│   └── app.css             ← Shared design system (tokens, components)
├── js/
│   └── auth-nav.js         ← Shared auth state + nav rendering
├── netlify/
│   └── functions/          ← Serverless API endpoints (Node.js)
├── images/                 ← Logo, backgrounds, feature visuals
├── netlify.toml            ← Build config + /api/* redirect rules
└── package.json            ← Dependencies (Mongoose, bcrypt, JWT, Groq SDK, Gemini SDK)
```

---

## ⚙️ Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | Vanilla HTML, CSS, JavaScript |
| **Fonts** | Space Grotesk, Inter, JetBrains Mono (Google Fonts) |
| **Charts** | Chart.js 4 |
| **Backend** | Node.js 18+ — Netlify Serverless Functions |
| **Database** | MongoDB Atlas via Mongoose |
| **Auth** | JWT (`jsonwebtoken`) + bcrypt password hashing |
| **AI** | Groq (`llama-3.3-70b-versatile`, primary) + Google Gemini 2.5 Flash (fallback) |
| **Nutrition API** | USDA FoodData Central |
| **Deployment** | Netlify (static frontend + functions) |

---

## ⚠️ Installation & Setup

### 1. Clone the repository

```bash
git clone https://github.com/Adithya-Prabakaran/Fitflex-App.git
cd Fitflex-App
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the root (already gitignored):

```env
MONGODB_URI=your_mongodb_atlas_connection_string
JWT_SECRET=your_jwt_secret_key
GROQ_API_KEY=your_groq_api_key
GEMINI_API_KEY=your_google_gemini_api_key
```

### 4. Run locally with Netlify CLI

```bash
npm install -g netlify-cli
netlify dev
```

This starts the frontend and serverless functions together on `http://localhost:8888`.

---

## 🌐 Deployment

The project is pre-configured for Netlify:

- `netlify.toml` sets the publish directory to `.` (HTML files in root)
- Functions live in `netlify/functions/`
- All `/api/*` routes are redirected to `/.netlify/functions/:splat`
- Root `/` redirects to `home_page.html`

Push to your connected GitHub repo and Netlify handles the rest. Set your environment variables in **Site settings → Environment variables** in the Netlify dashboard.

---

## 📋 API Endpoints

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/api/signup` | POST | Register a new user |
| `/api/login` | POST | Authenticate and return JWT |
| `/api/user-profile` | GET | Fetch authenticated user's profile |
| `/api/update-profile` | POST | Save profile changes + auto-log weight |
| `/api/user-tdee` | GET | Return calculated TDEE and goal |
| `/api/nutrition-search` | GET / POST | Search USDA food database / AI-parse a meal description |
| `/api/log-food` | POST | Save a food entry to today's log |
| `/api/food-log` | GET | Fetch today's entries or 14-day daily series |
| `/api/delete-food-entry` | POST | Remove a logged food item |
| `/api/log-weight` | POST | Log a weight entry with auto-BMI calculation |
| `/api/weight-history` | GET | Fetch weight/BMI history for trend chart |
| `/api/exercises` | GET | Search exercise library by name or category |
| `/api/workout-history` | GET | Fetch recent workout sessions |

---

## 🔮 Future Roadmap

- [ ] **Barcode scanner** for instant packaged food lookup
- [ ] **Water intake tracker** alongside the daily calorie log
- [ ] **Custom exercise creation** — add exercises not in the library
- [ ] **Export to CSV/PDF** — download food logs and progress history
- [ ] **Streaks and milestones** — gamify consistency
- [ ] **Mobile PWA** — installable app with offline support

---

*Project developed by Adithya Prabakaran*
