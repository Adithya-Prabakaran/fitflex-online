// File: netlify/functions/weight-history.js
const connectToDatabase = require('./utils/database');
const verifyToken = require('./utils/auth');

exports.handler = async (event) => {
    if (event.httpMethod !== 'GET') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    try {
        const decoded = verifyToken(event);
        const db = await connectToDatabase();
        const WeightLog = db.model('WeightLog');

        const limit = Math.min(parseInt(event.queryStringParameters?.limit) || 60, 200);
        const entries = await WeightLog.find({ userId: decoded.userId })
            .sort({ loggedAt: 1 })
            .limit(limit)
            .lean();

        return { statusCode: 200, body: JSON.stringify({ entries }) };
    } catch (error) {
        console.error('weight-history error:', error);
        if (error.name === 'AuthError' || error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
            return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized' }) };
        }
        return { statusCode: 500, body: JSON.stringify({ error: 'An internal server error occurred.' }) };
    }
};
