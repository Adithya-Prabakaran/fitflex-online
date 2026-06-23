# FitFlex

A full-stack health & wellness tracker: live nutrition lookups, an AI-generated meal planner,
a workout tracker backed by a real exercise database, and a progress dashboard with weight/BMI
and calorie trend charts.

**Stack:** vanilla HTML/CSS/JS frontend · Netlify Functions (Node) backend · MongoDB (Mongoose) · JWT auth

## Features

| Feature | What it does | Backed by |
|---|---|---|
| **Calorie Tracker** | Type a meal in plain language ("2 boiled eggs and a cup of rice") and get calories + macros, logged per day | [Nutritionix API](https://www.nutritionix.com/business/api) |
| **AI Meal Planner** | Generates a multi-day meal plan for your diet type/goal/calorie target, with a grocery list and tips | [Google Gemini](https://ai.google.dev/) (structured JSON output) |
| **Workout Tracker** | Search a real exercise library, log sets/reps/weight per session, view history | [wger.de](https://wger.de/) exercise API (free, no key) |
| **Progress Dashboard** | Log weight, see BMI + weight trend and a 14-day calorie intake chart | MongoDB + Chart.js |
| **Profile / BMR-TDEE** | Auto-recalculates BMR/TDEE (Mifflin-St Jeor) whenever your stats change | MongoDB |

## Project structure

```
/css/app.css              design system (CSS variables, components)
/js/auth-nav.js           shared nav/auth-state script used by every page
/models/                  Mongoose schemas (User, Calorie, WeightLog, WorkoutLog, FoodLog)
/netlify/functions/       serverless API endpoints (see table below)
*.html                    pages
```

### API endpoints (Netlify Functions, exposed at `/api/*`)

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/signup`, `/api/login`, `/api/logout` | POST | auth |
| `/api/user-profile`, `/api/update-profile` | GET / POST | profile + BMR/TDEE recalculation |
| `/api/user-tdee` | GET | current TDEE |
| `/api/nutrition-search` | GET / POST | Nutritionix autocomplete + natural-language nutrient lookup |
| `/api/log-food`, `/api/food-log`, `/api/delete-food-entry` | POST / GET / POST | daily food log CRUD |
| `/api/generate-meal-plan` | POST | Gemini-generated structured meal plan |
| `/api/exercises` | GET | wger.de exercise search/browse proxy |
| `/api/log-workout`, `/api/workout-history` | POST / GET | workout session CRUD |
| `/api/log-weight`, `/api/weight-history` | POST / GET | weight/BMI log for the dashboard |

## Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Environment variables** — copy `.env.example` to `.env` for local dev (or set these directly
   in Netlify's site settings → Environment variables for deployment):
   - `MONGODB_URI` — a MongoDB Atlas (or local) connection string
   - `JWT_SECRET` — any long random string
   - `NUTRITIONIX_APP_ID` / `NUTRITIONIX_APP_KEY` — free at nutritionix.com/business/api
   - `GEMINI_API_KEY` — free at aistudio.google.com/app/apikey
   - `GEMINI_MODEL` (optional) — defaults to `gemini-2.5-flash`; override if Google retires that name

3. **Run locally with the Netlify CLI** (recommended — it serves the static files *and* the
   functions together, matching production):
   ```bash
   npm install -g netlify-cli
   netlify dev
   ```

4. **Deploy** — push to GitHub and connect the repo in Netlify. `netlify.toml` already points
   the build at the repo root and `netlify/functions`.

## Notes on the rebuild

- The old calorie tracker and meal planner read from a static CSV imported into MongoDB
  (`Meal_Planner_Dataset.csv` / `insert.js` / `FoodItem` model). These have been removed in favor
  of live API calls, so food data is no longer capped to ~a few hundred hardcoded items.
- The old `server.js` (a plain Express + express-session app) was dead code left over from before
  the migration to Netlify Functions + JWT auth — it's been removed.
- All API keys are kept server-side inside Netlify Functions; the frontend never sees them.
