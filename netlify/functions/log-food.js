// File: netlify/functions/log-food.js
const connectToDatabase = require('./utils/database');
const verifyToken = require('./utils/auth');

exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    try {
        const decoded = verifyToken(event);
        const db = await connectToDatabase();
        const FoodLog = db.model('FoodLog');

        const { date, meal, name, servingQty, servingUnit, calories, protein, carbs, fat } = JSON.parse(event.body);

        if (!date || !meal || !name || calories === undefined) {
            return { statusCode: 400, body: JSON.stringify({ error: 'date, meal, name and calories are required' }) };
        }

        const entry = await FoodLog.create({
            userId: decoded.userId,
            date, meal, name,
            servingQty, servingUnit,
            calories, protein, carbs, fat
        });

        return { statusCode: 201, body: JSON.stringify({ success: true, entry }) };
    } catch (error) {
        console.error('log-food error:', error);
        if (error.name === 'AuthError' || error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
            return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized' }) };
        }
        return { statusCode: 500, body: JSON.stringify({ error: 'An internal server error occurred.' }) };
    }
};
