// File: netlify/functions/food-log.js
// GET ?date=YYYY-MM-DD       -> all entries for that day (calorie tracker page)
// GET ?range=14              -> daily calorie totals for the last N days (dashboard chart)
const connectToDatabase = require('./utils/database');
const verifyToken = require('./utils/auth');

exports.handler = async (event) => {
    if (event.httpMethod !== 'GET') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    try {
        const decoded = verifyToken(event);
        const db = await connectToDatabase();
        const FoodLog = db.model('FoodLog');

        const { date, range } = event.queryStringParameters || {};

        if (range) {
            const days = Math.min(parseInt(range) || 14, 90);
            const since = new Date();
            since.setDate(since.getDate() - days);
            const sinceStr = since.toISOString().slice(0, 10);

            const entries = await FoodLog.find({ userId: decoded.userId, date: { $gte: sinceStr } }).lean();
            const totals = {};
            entries.forEach(e => {
                totals[e.date] = (totals[e.date] || 0) + e.calories;
            });
            const series = Object.entries(totals)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([d, calories]) => ({ date: d, calories }));

            return { statusCode: 200, body: JSON.stringify({ series }) };
        }

        const targetDate = date || new Date().toISOString().slice(0, 10);
        const entries = await FoodLog.find({ userId: decoded.userId, date: targetDate }).sort({ loggedAt: 1 }).lean();

        return { statusCode: 200, body: JSON.stringify({ entries }) };
    } catch (error) {
        console.error('food-log error:', error);
        if (error.name === 'AuthError' || error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
            return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized' }) };
        }
        return { statusCode: 500, body: JSON.stringify({ error: 'An internal server error occurred.' }) };
    }
};
