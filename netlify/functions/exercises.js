// Searches a static, bundled exercise dataset (curated from wger.de + others
// by the open-source exercemus project, MIT-licensed) instead of calling
// wger's live API directly. wger's public API has restructured its exercise
// endpoint a few times (names moved out of the main listing into a separate
// translations resource), which made it an unreliable thing to depend on at
// request time. Bundling a static snapshot means this never breaks due to
// an upstream API change, and it's faster since there's no network hop.
const verifyToken = require('./utils/auth');
const exerciseData = require('./data/exercises.json');

const ALL_EXERCISES = exerciseData.exercises || [];

function toResultShape(ex) {
    return {
        id: ex.name, // dataset has no numeric id; name is unique enough as a key
        name: ex.name,
        category: ex.category,
        equipment: ex.equipment || [],
        primaryMuscles: ex.primary_muscles || [],
        description: ex.description || (ex.instructions || [])[0] || ''
    };
}

exports.handler = async (event) => {
    if (event.httpMethod !== 'GET') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    try {
        verifyToken(event);

        const { term, category } = event.queryStringParameters || {};
        let results = ALL_EXERCISES;

        if (category) {
            results = results.filter(ex => ex.category === category);
        }

        if (term && term.trim().length >= 2) {
            const needle = term.trim().toLowerCase();
            results = results.filter(ex => ex.name.toLowerCase().includes(needle));
        }

        const items = results.slice(0, 30).map(toResultShape);

        return {
            statusCode: 200,
            headers: { 'Cache-Control': 'public, max-age=3600' },
            body: JSON.stringify({ items })
        };
    } catch (error) {
        console.error('exercises function error:', error);
        if (error.name === 'AuthError' || error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
            return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized' }) };
        }
        return { statusCode: 500, body: JSON.stringify({ error: 'Exercise library is unavailable right now.' }) };
    }
};