// File: netlify/functions/generate-meal-plan.js
//
// LLM STRATEGY: Groq primary → Gemini fallback
// ─────────────────────────────────────────────────────────
// Primary:  Groq (llama-3.3-70b-versatile) — OpenAI-compatible, fast free tier
//           Free tier: 30 RPM / 6,000 TPM / ~500K tokens per day
// Fallback: Gemini Flash-Lite — kicks in automatically on Groq 429/5xx/network errors
//
// Batch size = 2 days per call (sweet spot: ~4s, safe JSON size, under 10s timeout)
// 7-day plan = 4 calls (batches: [1,2] [3,4] [5,6] [7]) + 1 grocery = 5 total
// Retries are handled by the FRONTEND with proper backoff — backend makes ONE attempt per provider.

const verifyToken = require('./utils/auth');

const GROQ_API_KEY   = process.env.GROQ_API_KEY;
const GROQ_MODEL     = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL   = process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite';

// ─── System instruction ───────────────────────────────────────────────────────
const SYSTEM_INSTRUCTIONS = `You are a practical nutrition coach for the FitFlex app.
Your job is to build real, named meal plans — not ingredient lists.

CRITICAL RULES — follow every one exactly:
1. Every meal must be a NAMED DISH (e.g. "Paneer Bhurji with Paratha", "Rajma Chawal").
   Never output a plain ingredient list. "items" lists components of the dish, not raw ingredients.
2. Respect the cuisine style strictly (Indian = real Indian dishes only, etc.).
3. DIET TYPE — this is NON-NEGOTIABLE. Violating this is a critical failure:
   - vegetarian: ZERO meat, ZERO fish, ZERO seafood, ZERO chicken, ZERO eggs.
     Allowed protein sources: paneer, dal, beans, lentils, tofu, dairy (milk/curd/cheese), nuts, seeds.
   - vegan: ZERO meat, ZERO fish, ZERO eggs, ZERO dairy (no paneer, no curd, no milk, no ghee, no cheese).
     Allowed protein sources: dal, beans, lentils, tofu, tempeh, nuts, seeds, soy milk.
   - keto: ZERO grains (no rice, no roti, no bread, no pasta, no oats). High fat, moderate protein.
   - high-protein: every meal must have at least 25g protein.
   - balanced: no restrictions beyond allergies and dislikes.
   If diet type is vegetarian or vegan, scan every single ingredient in every item before outputting — if any is meat/fish/egg/dairy(for vegan), REPLACE it.
4. CALORIES & MACROS: The sum of all meal calories for a day MUST equal the daily target within 5%.
   Compute each meal's calories precisely: protein*4 + carbs*4 + fat*9 = meal calories.
   The dailyTotals must be the actual sum of all meal values — never a guess.
   Distribute protein evenly: every meal should carry protein, not just dinner.
5. Meal slots: 2=Lunch+Dinner, 3=B+L+D, 4=B+L+Snack+D, 5=B+MorningSnack+L+EveningSnack+D,
   6=B+MorningSnack+L+AfternoonSnack+D+EveningSnack. Never add juice/tea/coffee/dessert unless asked.
6. MEAL TIMING — choose dishes appropriate for the time of day:
   BREAKFAST: Light, morning-appropriate dishes. For Indian/South Indian: idli, dosa, upma, poha, paratha,
   pesarattu, rava idli, medu vada with sambar, aloo paratha, besan chilla, paneer paratha, fruit yoghurt bowl.
   NEVER serve rice meals (rajma chawal, chole rice, biryani, sambar rice) at breakfast.
   LUNCH: Hearty main meals. For Indian: dal rice, rajma chawal, roti sabzi, chole bhature, pulao, biryani,
   thali-style combos. NEVER serve dosa/idli/upma at lunch or dinner.
   DINNER: Lighter than lunch but filling. For Indian: khichdi, dal roti, sabzi roti, paneer curry with roti,
   soup with bread/roti. Avoid very heavy fried items.
   SNACK: Small portions — fruits, nuts, chaas, sprouts chaat, roasted chana, dhokla, makhana. Never a full meal.
   Apply equivalent time-appropriate logic for other cuisines (Mediterranean, Western, East Asian, etc.).
7. Never repeat any dish across the days in this response or from the used-dishes list.
8. Output ONLY a valid JSON array — no prose, no markdown fences, no extra keys.`;

// ─── Prompt builders ──────────────────────────────────────────────────────────

function buildBatchPrompt({ days, dietType, goal, calories, mealsPerDay, allergies, dislikes, cuisine, usedMeals }) {
  const slotMap = {
    2: ['Lunch','Dinner'],
    3: ['Breakfast','Lunch','Dinner'],
    4: ['Breakfast','Lunch','Snack','Dinner'],
    5: ['Breakfast','Morning Snack','Lunch','Evening Snack','Dinner'],
    6: ['Breakfast','Morning Snack','Lunch','Afternoon Snack','Dinner','Evening Snack'],
  };
  const slots = slotMap[Math.min(6, Math.max(2, mealsPerDay))] || ['Breakfast','Lunch','Dinner'];

  // Derive macro targets from goal & diet type
  const proteinPct = dietType === 'high-protein' ? 0.35 : dietType === 'keto' ? 0.25 : 0.25;
  const fatPct     = dietType === 'keto' ? 0.65 : 0.30;
  const carbPct    = 1 - proteinPct - fatPct;
  const proteinG   = Math.round((calories * proteinPct) / 4);
  const fatG       = Math.round((calories * fatPct) / 9);
  const carbsG     = Math.round((calories * carbPct) / 4);

  const usedSection = usedMeals?.length
    ? `\nDo NOT use any of these dishes (already used): ${usedMeals.join(', ')}`
    : '';

  // Derive explicit forbidden foods string for the diet type
  const dietForbidden = {
    'vegetarian': 'FORBIDDEN (vegetarian): all meat, all fish/seafood, all eggs. Every item must be egg-free and meat-free.',
    'vegan':      'FORBIDDEN (vegan): all meat, all fish/seafood, all eggs, all dairy (no paneer/curd/milk/ghee/butter/cheese). Every item must be plant-based only.',
    'keto':       'FORBIDDEN (keto): all grains (rice, roti, bread, pasta, oats, poha, upma base). Use cauliflower rice or lettuce wraps instead.',
  };
  const forbiddenLine = dietForbidden[dietType] || '';

  return `Generate days ${days.join(' and ')} of a ${cuisine} meal plan.

Profile:
- Cuisine: ${cuisine}
- Diet type: ${dietType}${forbiddenLine ? '\n- ' + forbiddenLine : ''}
- Goal: ${goal}
- Daily calorie target: EXACTLY ${calories} kcal (sum of all meals must be within 5% of this)
- Daily macro targets: Protein ${proteinG}g · Carbs ${carbsG}g · Fat ${fatG}g
- Meal slots per day (use these exact names): ${slots.join(', ')}
- Allergies to strictly avoid: ${allergies?.length ? allergies.join(', ') : 'none'}
- Dislikes: ${dislikes?.length ? dislikes.join(', ') : 'none'}${usedSection}

IMPORTANT:
- Each meal "name" must be a real dish name appropriate for its slot (e.g. no idli/dosa at lunch/dinner).
- "items" = dish components with portion sizes.
- For each meal, verify: protein_g*4 + carbs_g*4 + fat_g*9 ≈ calories. Fix portions until it does.
- dailyTotals must be the actual arithmetic sum of all meal values for that day.

Return a JSON ARRAY with exactly ${days.length} object(s), one per day. No prose before or after.
[
  {
    "day": ${days[0]},
    "meals": [
      {
        "name": "Paneer Bhurji with Whole Wheat Paratha",
        "slot": "Breakfast",
        "items": [{"food":"Paneer Bhurji","qty":"150g"},{"food":"Whole Wheat Paratha","qty":"2 pieces"},{"food":"Curd","qty":"100g"}],
        "calories": 480, "protein": 28, "carbs": 42, "fat": 20
      }
    ],
    "dailyTotals": {"calories": ${calories}, "protein": ${proteinG}, "carbs": ${carbsG}, "fat": ${fatG}}
  }
]`;
}

function buildGroceryPrompt({ allDishNames, cuisine, dietType }) {
  return `Given these dishes from a ${cuisine} ${dietType} meal plan, produce a concise grocery list of raw ingredients only (no duplicates, sorted alphabetically, no brand names):
Dishes: ${allDishNames.join(', ')}

Return JSON only:
{"groceryList": ["string"]}`;
}

function buildReplacementPrompt({ dishName, slot, cuisine, dietType, allergies, calories }) {
  return `A user wants to replace "${dishName}" (${slot}, ~${calories} kcal) in their ${cuisine} ${dietType} meal plan.
Suggest 3 alternative ${cuisine} dishes for ${slot} that match the ${dietType} diet, are roughly the same calories (within 15%), and do not include: ${allergies?.length ? allergies.join(', ') : 'none'}.

Return JSON only:
{"suggestions": [{"name":"string","calories":0,"protein":0,"carbs":0,"fat":0,"items":[{"food":"string","qty":"string"}],"reason":"string"}]}`;
}

// ─── Groq caller (primary) — ONE attempt, no internal retries ────────────────
// OpenAI-compatible endpoint. Retry logic lives in the frontend.

async function callGroq(userPrompt, temperature = 0.3) {
  let res;
  try {
    res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature,
        max_tokens: 4000,
        // NOTE: response_format json_object is intentionally NOT used here.
        // Groq's json_object mode requires the top-level response to be a JSON
        // object ({}), but meal-plan batches return a JSON array ([]).
        // Forcing json_object causes Groq to wrap or corrupt the array,
        // which is why the last batch (often a single day) always fails.
        // We rely on the prompt's explicit JSON instruction instead.
        messages: [
          { role: 'system', content: SYSTEM_INSTRUCTIONS },
          { role: 'user',   content: userPrompt },
        ],
      }),
    });
  } catch (networkErr) {
    const err = new Error('Network error reaching Groq API.');
    err.status = 503;
    throw err;
  }

  const bodyText = await res.text();

  if (!res.ok) {
    console.error(`Groq ${res.status}:`, bodyText);

    if (res.status === 429) {
      // Groq returns retry-after in the header when rate-limited
      let retryAfter = 65;
      const headerVal = res.headers?.get?.('retry-after');
      if (headerVal) retryAfter = Math.ceil(parseFloat(headerVal)) + 2;
      const err = new Error(`Groq rate limited. Retry after ${retryAfter}s.`);
      err.status = 429;
      err.retryAfter = retryAfter;
      throw err;
    }

    const err = new Error(`Groq returned HTTP ${res.status}`);
    err.status = res.status;
    err.body   = bodyText;
    throw err;
  }

  let data;
  try { data = JSON.parse(bodyText); }
  catch (_) {
    const err = new Error('Groq response was not valid JSON.');
    err.status = 502;
    throw err;
  }

  const raw = data.choices?.[0]?.message?.content;
  if (!raw) {
    const reason = data.choices?.[0]?.finish_reason;
    console.error('Empty Groq response. finish_reason:', reason);
    const err = new Error(`Empty response from Groq (finish_reason: ${reason || 'unknown'}).`);
    err.status = 502;
    throw err;
  }

  return raw;
}

// ─── Gemini caller (fallback) — ONE attempt, no internal retries ──────────────

async function callGemini(userPrompt, temperature = 0.3) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTIONS }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature, responseMimeType: 'application/json' }
      })
    });
  } catch (networkErr) {
    const err = new Error('Network error reaching Gemini API.');
    err.status = 503;
    throw err;
  }

  const bodyText = await res.text();

  if (!res.ok) {
    console.error(`Gemini ${res.status}:`, bodyText);

    if (res.status === 429) {
      let retryAfter = 65;
      try {
        const parsed = JSON.parse(bodyText);
        const msg = parsed?.error?.message || '';
        const match = msg.match(/retry in ([\d.]+)s/i);
        if (match) retryAfter = Math.ceil(parseFloat(match[1])) + 2;
      } catch (_) {}
      const err = new Error(`Rate limited. Retry after ${retryAfter}s.`);
      err.status = 429;
      err.retryAfter = retryAfter;
      throw err;
    }

    const err = new Error(`Gemini returned HTTP ${res.status}`);
    err.status = res.status;
    err.body   = bodyText;
    throw err;
  }

  let data;
  try { data = JSON.parse(bodyText); }
  catch (_) {
    const err = new Error('Gemini response was not valid JSON.');
    err.status = 502;
    throw err;
  }

  const raw = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) {
    const reason = data.candidates?.[0]?.finishReason;
    console.error('Empty Gemini response. finishReason:', reason, 'promptFeedback:', JSON.stringify(data.promptFeedback));
    const err = new Error(`Empty response from Gemini (finishReason: ${reason || 'unknown'}).`);
    err.status = 502;
    throw err;
  }

  return raw;
}

// ─── LLM orchestrator: Groq → Gemini fallback ────────────────────────────────
// Falls back to Gemini whenever Groq fails with a non-429 error OR when
// Groq is not configured. 429s are propagated immediately so the frontend
// can apply its backoff logic without wasting a Gemini call.

async function callLLM(userPrompt, temperature = 0.3) {
  // If Groq key is present, try it first
  if (GROQ_API_KEY) {
    try {
      const result = await callGroq(userPrompt, temperature);
      console.log('[LLM] Served by Groq');
      return result;
    } catch (groqErr) {
      // Surface 429s immediately — no point burning the Gemini fallback
      if (groqErr.status === 429) throw groqErr;
      // For all other Groq errors, fall through to Gemini
      console.warn(`[LLM] Groq failed (${groqErr.status ?? 'network'}): ${groqErr.message} — falling back to Gemini`);
    }
  } else {
    console.warn('[LLM] GROQ_API_KEY not set — skipping Groq, using Gemini directly');
  }

  if (!GEMINI_API_KEY) {
    const err = new Error('No LLM provider available. Set GROQ_API_KEY and/or GEMINI_API_KEY.');
    err.status = 500;
    throw err;
  }

  const result = await callGemini(userPrompt, temperature);
  console.log('[LLM] Served by Gemini (fallback)');
  return result;
}

// ─── JSON extraction helpers ──────────────────────────────────────────────────
// Groq (without json_object mode) may wrap the response in markdown fences or
// in a {"days":[...]} envelope. This function strips fences and unwraps arrays.
function extractArray(raw) {
  // Strip markdown code fences if present
  let text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/,'').trim();

  // Try direct parse first
  let parsed;
  try { parsed = JSON.parse(text); } catch (_) {
    // Try to extract the first [...] substring (handles truncation prefix/suffix prose)
    const match = text.match(/(\[[\s\S]*\])/);
    if (!match) throw new Error('No JSON array found in response');
    parsed = JSON.parse(match[1]);
  }

  // If the model wrapped it: {"days":[...]} or {"plan":[...]} etc.
  if (parsed && !Array.isArray(parsed)) {
    const val = Object.values(parsed).find(v => Array.isArray(v));
    if (val) return val;
    // Single object wrapping one day? Wrap it.
    if (parsed.day !== undefined && parsed.meals) return [parsed];
    throw new Error('Expected JSON array but got an object without an array value');
  }

  return parsed;
}

// For routes that expect a plain object (grocery, replacement suggestions)
function extractObject(raw) {
  let text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try { return JSON.parse(text); } catch (_) {}
  // Try to grab first {...} block
  const match = text.match(/(\{[\s\S]*\})/);
  if (!match) throw new Error('No JSON object found in response');
  return JSON.parse(match[1]);
}

// ─── Handler ─────────────────────────────────────────────────────────────────

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  try {
    verifyToken(event);

    if (!GROQ_API_KEY && !GEMINI_API_KEY) {
      return { statusCode: 500, body: JSON.stringify({ error: 'No LLM API key configured. Set GROQ_API_KEY and/or GEMINI_API_KEY.' }) };
    }

    const body = JSON.parse(event.body || '{}');

    // ── Route: suggest-replacement ──────────────────────────────────────────
    if (body.action === 'suggest-replacement') {
      const { dishName, slot, cuisine = 'Indian', dietType = 'balanced', allergies = [], calories = 400 } = body;
      try {
        const raw  = await callLLM(buildReplacementPrompt({ dishName, slot, cuisine, dietType, allergies, calories }), 0.4);
        const data = extractObject(raw);
        return { statusCode: 200, body: JSON.stringify(data) };
      } catch (err) {
        const code = err.status === 429 ? 429 : 502;
        return { statusCode: code, body: JSON.stringify({ error: err.message, retryAfter: err.retryAfter }) };
      }
    }

    // ── Route: grocery list ─────────────────────────────────────────────────
    if (body.action === 'generate-grocery') {
      const { allDishNames = [], cuisine = 'Indian', dietType = 'balanced' } = body;
      if (!allDishNames.length) return { statusCode: 200, body: JSON.stringify({ groceryList: [] }) };
      try {
        const raw  = await callLLM(buildGroceryPrompt({ allDishNames, cuisine, dietType }), 0.2);
        const data = extractObject(raw);
        return { statusCode: 200, body: JSON.stringify({ groceryList: data.groceryList || [] }) };
      } catch (err) {
        // Non-fatal — return empty list so the rest of the plan still shows
        console.error('Grocery parse failed:', err.message);
        return { statusCode: 200, body: JSON.stringify({ groceryList: [] }) };
      }
    }

    // ── Route: batch day generation ─────────────────────────────────────────
    const {
      days        = [1],
      dietType    = 'balanced',
      goal        = 'maintenance',
      calories    = 2000,
      mealsPerDay = 4,
      allergies   = [],
      dislikes    = [],
      cuisine     = 'Indian',
      usedMeals   = []
    } = body;

    if (!Array.isArray(days) || days.length === 0) {
      return { statusCode: 400, body: JSON.stringify({ error: 'days must be a non-empty array.' }) };
    }
    // Hard cap at 2 — this is the key change. 4-day batches timed out; 2-day batches are ~4s.
    if (days.length > 2) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Maximum 2 days per batch.' }) };
    }

    const prompt = buildBatchPrompt({ days, dietType, goal, calories, mealsPerDay, allergies, dislikes, cuisine, usedMeals });

    let raw;
    try {
      raw = await callLLM(prompt, 0.3);
    } catch (err) {
      if (err.status === 429) {
        return { statusCode: 429, body: JSON.stringify({ error: err.message, retryAfter: err.retryAfter }) };
      }
      // Surface the real error to the frontend (visible in terminal + user sees specific message)
      return {
        statusCode: 502,
        body: JSON.stringify({ error: err.message || 'Meal plan generator unavailable. Please try again.' })
      };
    }

    let batchDays;
    try {
      batchDays = extractArray(raw);
      if (!Array.isArray(batchDays)) throw new Error('Expected array at top level');
    } catch (e) {
      console.error('JSON parse failed. Raw:', raw?.slice(0, 300));
      return { statusCode: 502, body: JSON.stringify({ error: 'AI returned malformed data. Please try again.' }) };
    }

    // Fill dailyTotals if model omitted them
    batchDays = batchDays.map(day => {
      if (!day.dailyTotals?.calories) {
        day.dailyTotals = (day.meals || []).reduce((acc, m) => ({
          calories: acc.calories + (m.calories || 0),
          protein:  acc.protein  + (m.protein  || 0),
          carbs:    acc.carbs    + (m.carbs    || 0),
          fat:      acc.fat      + (m.fat      || 0),
        }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
      }
      return day;
    });

    return { statusCode: 200, body: JSON.stringify({ success: true, days: batchDays }) };

  } catch (error) {
    console.error('generate-meal-plan unhandled error:', error);
    if (['AuthError','JsonWebTokenError','TokenExpiredError'].includes(error.name)) {
      return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized' }) };
    }
    return { statusCode: 500, body: JSON.stringify({ error: 'Internal server error.' }) };
  }
};