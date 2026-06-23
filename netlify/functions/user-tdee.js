const connectToDatabase = require('./utils/database');
const verifyToken = require('./utils/auth');

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }
  
  try {
    const decoded = verifyToken(event);
    if (!decoded || !decoded.userId) {
      return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized: Invalid token' }) };
    }

    const db = await connectToDatabase();
    const Calorie = db.model('Calorie');
    const User = db.model('User'); // Added User model lookup

    const calorieData = await Calorie.findOne({ userId: decoded.userId });
    const userData = await User.findById(decoded.userId).lean(); 
    
    // Fallback to maintenance if no goal is set yet
    const goal = userData?.goal || 'maintenance';

    if (!calorieData || !calorieData.tdee) {
      return { 
        statusCode: 200, 
        body: JSON.stringify({ tdee: 2000, goal }) // Pass goal to frontend
      };
    }
    
    return { 
      statusCode: 200, 
      body: JSON.stringify({ tdee: Math.round(calorieData.tdee), goal }) // Pass goal to frontend
    };

  } catch (error) {
    console.error('Error in user-tdee function:', error);
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized: ' + error.message }) };
    }
    return { statusCode: 500, body: JSON.stringify({ error: 'Internal server error' }) };
  }
};