// File: netlify/functions/workout-history.js
const connectToDatabase = require('./utils/database');
const verifyToken = require('./utils/auth');

exports.handler = async (event) => {
    if (event.httpMethod !== 'GET') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    try {
        const decoded = verifyToken(event);
        const db = await connectToDatabase();
        const WorkoutLog = db.model('WorkoutLog');

        const limit = Math.min(parseInt(event.queryStringParameters?.limit) || 30, 100);
        const entries = await WorkoutLog.find({ userId: decoded.userId })
            .sort({ loggedAt: -1 })
            .limit(limit)
            .lean();

        return { statusCode: 200, body: JSON.stringify({ entries }) };
    } catch (error) {
        console.error('workout-history error:', error);
        if (error.name === 'AuthError' || error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
            return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized' }) };
        }
        return { statusCode: 500, body: JSON.stringify({ error: 'An internal server error occurred.' }) };
    }
};
