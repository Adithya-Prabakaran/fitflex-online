// File: netlify/functions/log-weight.js
const connectToDatabase = require('./utils/database');
const verifyToken = require('./utils/auth');

exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    try {
        const decoded = verifyToken(event);
        const db = await connectToDatabase();
        const User = db.model('User');
        const WeightLog = db.model('WeightLog');

        const { weight } = JSON.parse(event.body);
        if (!weight || weight <= 0) {
            return { statusCode: 400, body: JSON.stringify({ error: 'A valid weight (kg) is required' }) };
        }

        const user = await User.findById(decoded.userId).lean();
        let bmi = null;
        if (user && user.height) {
            const heightM = user.height / 100;
            bmi = Math.round((weight / (heightM * heightM)) * 10) / 10;
        }

        // Keep the user's profile weight in sync with their latest log
        await User.findByIdAndUpdate(decoded.userId, { $set: { weight } });

        const entry = await WeightLog.create({ userId: decoded.userId, weight, bmi });

        return {
            statusCode: 201,
            body: JSON.stringify({ success: true, entry })
        };
    } catch (error) {
        console.error('log-weight error:', error);
        if (error.name === 'AuthError' || error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
            return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized' }) };
        }
        return { statusCode: 500, body: JSON.stringify({ error: 'An internal server error occurred.' }) };
    }
};
