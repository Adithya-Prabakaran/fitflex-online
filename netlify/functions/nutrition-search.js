// File: netlify/functions/nutrition-search.js
//
// NUTRITION BACKEND STRATEGY (Indian-food-first)
// ────────────────────────────────────────────────────────────────────────
// Layer 1 — USDA FoodData Central (FDC_API_KEY)
//   Free, instant API key from fdc.nal.usda.gov/api-key-signup
//   1,000 req/hr. Has Indian raw ingredients + many common dishes.
//   Used for: GET autocomplete suggestions + POST nutrient lookup.
//
// Layer 2 — Groq AI (GROQ_API_KEY, llama-3.3-70b-versatile)
//   Free tier: 30 RPM / 6,000 TPM. Fast (~1s). Excellent at Indian
//   home-cooked dishes (dal tadka, sabzi, biryani, etc.) that structured
//   databases miss because they're prepared differently in every kitchen.
//
// Layer 3 — Gemini AI (GEMINI_API_KEY) — final fallback
//   Kicks in only if both FDC and Groq fail or are unconfigured.
//
// GET  ?query=string  → autocomplete list (FDC; empty if key missing)
// POST { query }      → full nutrient breakdown (FDC → Groq → Gemini)

const verifyToken = require('./utils/auth');

// ── Keys & feature flags ─────────────────────────────────────────────────────
const FDC_API_KEY    = process.env.FDC_API_KEY;
const USE_FDC        = Boolean(FDC_API_KEY);

const GROQ_API_KEY   = process.env.GROQ_API_KEY;
const GROQ_MODEL     = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
const USE_GROQ       = Boolean(GROQ_API_KEY);

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL   = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const USE_GEMINI     = Boolean(GEMINI_API_KEY);

// Nutritionix kept as optional bonus — won't break if absent
const NIX_APP_ID  = process.env.NUTRITIONIX_APP_ID;
const NIX_APP_KEY = process.env.NUTRITIONIX_APP_KEY;
const USE_NIX     = Boolean(NIX_APP_ID && NIX_APP_KEY);

// ── Shared AI system prompt ───────────────────────────────────────────────────
// Explicitly biased toward Indian cooking reality (ghee, oil quantities,
// actual serving sizes for roti/rice/dal as eaten in Indian households).
const NUTRITION_SYSTEM_PROMPT = `You are a nutrition estimation engine specialised in Indian cuisine for the FitFlex app.

Given a free-text description of food eaten, break it into individual food items and estimate realistic nutrition for the stated or typical Indian portion size.

IMPORTANT — Indian cooking guidelines:
- Dal (cooked): ~130 kcal per cup, protein ~8g. Accounts for tempering oil/ghee.
- Roti/chapati (medium, 30g): ~80 kcal, protein ~2.5g, carbs ~15g, fat ~1.5g.
- Paratha (plain, 60g): ~180 kcal. Stuffed paratha: ~220 kcal.
- Basmati rice (cooked, 1 cup / 180g): ~240 kcal, protein ~5g, carbs ~53g.
- Idli (1 piece, 40g): ~39 kcal. Dosa (1 medium): ~168 kcal.
- Sabzi/curry with oil/ghee: add ~80–120 kcal for cooking fat per serving.
- Sambar (1 cup): ~90 kcal. Rasam (1 cup): ~60 kcal.
- Biryani (1 cup, 200g): ~290 kcal, protein ~12g.
- Paneer (100g): ~265 kcal, protein ~18g.
- Use realistic home-cooking fat amounts, not zero-fat assumptions.

Output ONLY valid JSON, no prose, no markdown fences:
{"foods": [{"name": "string", "servingQty": number, "servingUnit": "string", "calories": number, "protein": number, "carbs": number, "fat": number}]}`;

// ── FDC nutrient ID mapping ───────────────────────────────────────────────────
// FDC returns nutrients as an array; we pick out the ones we need by ID.
const FDC_NUTRIENT = { ENERGY: 1008, PROTEIN: 1003, CARBS: 1005, FAT: 1004 };

function extractFdcNutrients(nutrientsArr = []) {
  const map = {};
  for (const n of nutrientsArr) map[n.nutrientId] = n.value;
  return {
    calories: Math.round(map[FDC_NUTRIENT.ENERGY] || 0),
    protein:  Math.round((map[FDC_NUTRIENT.PROTEIN] || 0) * 10) / 10,
    carbs:    Math.round((map[FDC_NUTRIENT.CARBS]   || 0) * 10) / 10,
    fat:      Math.round((map[FDC_NUTRIENT.FAT]     || 0) * 10) / 10,
  };
}

// ── FDC: autocomplete suggestions ────────────────────────────────────────────
async function fdcSuggest(query) {
  // FDC's /foods/search handles Indian ingredient names well
  const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${FDC_API_KEY}&query=${encodeURIComponent(query)}&pageSize=10&dataType=Foundation,SR%20Legacy,Survey%20(FNDDS)`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`FDC suggest failed: ${res.status}`);
  const data = await res.json();
  // Return in the same {common, branded} shape the frontend already expects
  const common = (data.foods || []).slice(0, 8).map(f => ({
    name: f.description,
    fdcId: f.fdcId,
  }));
  return { common, branded: [] };
}

// ── FDC: full nutrient lookup for a free-text query ──────────────────────────
// FDC doesn't have a "natural language" endpoint like Nutritionix does, so we
// search for each word-token individually, grab the best match, and scale by
// the quantity the user mentioned. For complex sentences ("2 chapati and dal")
// we fall through to the AI layer which handles it much better.
async function fdcLookup(query) {
  const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${FDC_API_KEY}&query=${encodeURIComponent(query)}&pageSize=5&dataType=Foundation,SR%20Legacy,Survey%20(FNDDS)`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`FDC lookup failed: ${res.status}`);
  const data = await res.json();
  if (!data.foods?.length) return null; // signal: fall through to AI

  // FDC nutrients come per 100g. We default to a 100g serving and let the
  // user see that clearly, since we can't reliably parse "1 cup" from a
  // free-text string without NLP — the AI layers do that better.
  const top = data.foods[0];
  const macros = extractFdcNutrients(top.foodNutrients);
  if (!macros.calories) return null; // empty result — fall through

  return [{
    name: top.description,
    servingQty: 100,
    servingUnit: 'g',
    calories: macros.calories,
    protein:  macros.protein,
    carbs:    macros.carbs,
    fat:      macros.fat,
    source:   'fdc',
  }];
}

// ── Groq AI: full natural-language nutrition estimation ──────────────────────
async function estimateWithGroq(query) {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      temperature: 0.3,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: NUTRITION_SYSTEM_PROMPT },
        { role: 'user',   content: `Food eaten: ${query}` },
      ],
    }),
  });

  if (!res.ok) {
    const txt = await res.text();
    console.error('Groq nutrition error:', res.status, txt);
    throw new Error(`GROQ_${res.status}`);
  }

  const data = await res.json();
  const rawText = data.choices?.[0]?.message?.content;
  if (!rawText) throw new Error('GROQ_EMPTY_RESPONSE');

  const parsed = JSON.parse(rawText);
  return normaliseFoods(parsed.foods || [], 'groq');
}

// ── Gemini AI: final fallback ─────────────────────────────────────────────────
async function estimateWithGemini(query) {
  if (!USE_GEMINI) throw new Error('Gemini not configured');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: NUTRITION_SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: `Food eaten: ${query}` }] }],
      generationConfig: { temperature: 0.3, responseMimeType: 'application/json' }
    })
  });

  if (!res.ok) {
    const txt = await res.text();
    console.error('Gemini nutrition error:', res.status, txt);
    throw new Error('GEMINI_REQUEST_FAILED');
  }

  const data = await res.json();
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) throw new Error('GEMINI_EMPTY_RESPONSE');

  const parsed = JSON.parse(rawText);
  return normaliseFoods(parsed.foods || [], 'gemini');
}

function normaliseFoods(foods, source) {
  return foods.map(f => ({
    name:        f.name,
    servingQty:  f.servingQty,
    servingUnit: f.servingUnit,
    calories:    Math.round(f.calories || 0),
    protein:     Math.round((f.protein || 0) * 10) / 10,
    carbs:       Math.round((f.carbs   || 0) * 10) / 10,
    fat:         Math.round((f.fat     || 0) * 10) / 10,
    source,
  }));
}

// ── Whether a query looks like a home-cooked / multi-item Indian dish ─────────
// If so, skip FDC lookup and go straight to AI — FDC would just return a
// single ingredient match which is less useful than AI's full breakdown.
function isComplexQuery(query) {
  const multiWord = query.trim().split(/\s+/).length > 3;
  const hasQty    = /\d/.test(query);
  const indianDish = /\b(dal|daal|sabzi|curry|biryani|roti|chapati|paratha|idli|dosa|sambar|rasam|upma|poha|khichdi|rajma|chole|paneer|korma|halwa|kheer|pulao|uttapam|vada|pongal|thali)\b/i.test(query);
  return indianDish || (multiWord && hasQty);
}

// ── Main handler ──────────────────────────────────────────────────────────────
exports.handler = async (event) => {
  try {
    verifyToken(event);

    // ── GET: autocomplete suggestions ────────────────────────────────────────
    if (event.httpMethod === 'GET') {
      const query = (event.queryStringParameters?.query || '').trim();
      if (query.length < 2) {
        return { statusCode: 200, body: JSON.stringify({ common: [], branded: [] }) };
      }

      // Try FDC first; fall back to Nutritionix if FDC not configured
      if (USE_FDC) {
        try {
          const suggestions = await fdcSuggest(query);
          return { statusCode: 200, body: JSON.stringify(suggestions) };
        } catch (e) {
          console.warn('FDC suggest failed, trying Nutritionix:', e.message);
        }
      }

      if (USE_NIX) {
        try {
          const res = await fetch(`https://trackapi.nutritionix.com/v2/search/instant?query=${encodeURIComponent(query)}`, {
            headers: { 'x-app-id': NIX_APP_ID, 'x-app-key': NIX_APP_KEY, 'x-remote-user-id': '0' }
          });
          if (!res.ok) throw new Error(`Nix: ${res.status}`);
          const data = await res.json();
          const common   = (data.common   || []).slice(0, 8).map(f => ({ name: f.food_name }));
          const branded  = (data.branded  || []).slice(0, 5).map(f => ({ name: f.food_name, brand: f.brand_name }));
          return { statusCode: 200, body: JSON.stringify({ common, branded }) };
        } catch (e) {
          console.warn('Nutritionix suggest failed:', e.message);
        }
      }

      // Nothing configured — return empty (autocomplete is non-critical)
      return { statusCode: 200, body: JSON.stringify({ common: [], branded: [] }) };
    }

    // ── POST: nutrient breakdown ──────────────────────────────────────────────
    if (event.httpMethod === 'POST') {
      const { query } = JSON.parse(event.body || '{}');
      if (!query?.trim()) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Describe what you ate, e.g. "2 roti with dal"' }) };
      }

      const q = query.trim();

      // ── Layer 1: FDC — only for simple single-ingredient queries ─────────
      if (USE_FDC && !isComplexQuery(q)) {
        try {
          const foods = await fdcLookup(q);
          if (foods) {
            console.log('[nutrition] Served by FDC');
            return { statusCode: 200, body: JSON.stringify({ foods, source: 'fdc' }) };
          }
        } catch (e) {
          console.warn('[nutrition] FDC lookup failed, falling through to AI:', e.message);
        }
      }

      // ── Layer 2: Groq AI ──────────────────────────────────────────────────
      if (USE_GROQ) {
        try {
          const foods = await estimateWithGroq(q);
          console.log('[nutrition] Served by Groq');
          return { statusCode: 200, body: JSON.stringify({ foods, source: 'groq' }) };
        } catch (e) {
          console.warn('[nutrition] Groq failed, falling through to Gemini:', e.message);
        }
      }

      // ── Layer 3: Gemini AI ────────────────────────────────────────────────
      if (USE_GEMINI) {
        try {
          const foods = await estimateWithGemini(q);
          console.log('[nutrition] Served by Gemini (fallback)');
          return { statusCode: 200, body: JSON.stringify({ foods, source: 'gemini' }) };
        } catch (e) {
          console.error('[nutrition] All backends failed:', e.message);
        }
      }

      // ── Layer 4: Nutritionix (if key eventually arrives) ──────────────────
      if (USE_NIX) {
        try {
          const res = await fetch('https://trackapi.nutritionix.com/v2/natural/nutrients', {
            method: 'POST',
            headers: { 'x-app-id': NIX_APP_ID, 'x-app-key': NIX_APP_KEY, 'x-remote-user-id': '0', 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: q })
          });
          if (res.ok) {
            const data = await res.json();
            const foods = (data.foods || []).map(f => ({
              name: f.food_name, servingQty: f.serving_qty, servingUnit: f.serving_unit,
              calories: Math.round(f.nf_calories || 0),
              protein:  Math.round((f.nf_protein || 0) * 10) / 10,
              carbs:    Math.round((f.nf_total_carbohydrate || 0) * 10) / 10,
              fat:      Math.round((f.nf_total_fat || 0) * 10) / 10,
              source: 'nutritionix',
            }));
            return { statusCode: 200, body: JSON.stringify({ foods, source: 'nutritionix' }) };
          }
        } catch (e) {
          console.error('[nutrition] Nutritionix also failed:', e.message);
        }
      }

      return { statusCode: 422, body: JSON.stringify({ error: "Couldn't work out the nutrition for that. Try rephrasing, e.g. '2 roti with 1 cup dal'." }) };
    }

    return { statusCode: 405, body: 'Method Not Allowed' };

  } catch (error) {
    console.error('nutrition-search unhandled error:', error);
    if (['AuthError','JsonWebTokenError','TokenExpiredError'].includes(error.name)) {
      return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized' }) };
    }
    return { statusCode: 500, body: JSON.stringify({ error: 'An internal server error occurred.' }) };
  }
};