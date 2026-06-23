// File: models/WeightLog.js
const mongoose = require('mongoose');

const weightLogSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },
    weight: { type: Number, required: true },   // kg
    bmi: { type: Number },                       // computed at log time from user's height
    loggedAt: { type: Date, default: Date.now }
}, {
    collection: 'weightlogs'
});

weightLogSchema.index({ userId: 1, loggedAt: 1 });

module.exports = mongoose.model('WeightLog', weightLogSchema);
