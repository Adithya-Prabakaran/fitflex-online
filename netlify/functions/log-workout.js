// File: netlify/functions/log-workout.js
const connectToDatabase = require('./utils/database');
const verifyToken = require('./utils/auth');

exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    try {
        const decoded = verifyToken(event);
        const db = await connectToDatabase();
        const WorkoutLog = db.model('WorkoutLog');

        const { title, exercises, totalDurationMinutes, caloriesBurned } = JSON.parse(event.body);

        if (!Array.isArray(exercises) || exercises.length === 0) {
            return { statusCode: 400, body: JSON.stringify({ error: 'At least one exercise is required' }) };
        }

        const entry = await WorkoutLog.create({
            userId: decoded.userId,
            title: title || 'Workout',
            exercises,
            totalDurationMinutes: totalDurationMinutes || 0,
            caloriesBurned: caloriesBurned || 0
        });

        return { statusCode: 201, body: JSON.stringify({ success: true, entry }) };
    } catch (error) {
        console.error('log-workout error:', error);
        if (error.name === 'AuthError' || error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
            return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized' }) };
        }
        return { statusCode: 500, body: JSON.stringify({ error: 'An internal server error occurred.' }) };
    }
};
