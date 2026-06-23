// File: models/FoodLog.js
const mongoose = require('mongoose');

const foodLogSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },
    date: { type: String, required: true },     // 'YYYY-MM-DD', local day bucket
    meal: { type: String, enum: ['breakfast', 'lunch', 'snacks', 'dinner'], required: true },
    name: { type: String, required: true },
    servingQty: { type: Number },
    servingUnit: { type: String },
    calories: { type: Number, required: true },
    protein: { type: Number, default: 0 },
    carbs: { type: Number, default: 0 },
    fat: { type: Number, default: 0 },
    loggedAt: { type: Date, default: Date.now }
}, {
    collection: 'foodlogs'
});

foodLogSchema.index({ userId: 1, date: 1 });

module.exports = mongoose.model('FoodLog', foodLogSchema);
