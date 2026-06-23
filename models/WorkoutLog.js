// File: models/WorkoutLog.js
const mongoose = require('mongoose');

const exerciseEntrySchema = new mongoose.Schema({
    exerciseId: { type: String },       // id from the wger exercise API (or 'custom')
    name: { type: String, required: true },
    sets: { type: Number, default: 0 },
    reps: { type: Number, default: 0 },
    weight: { type: Number, default: 0 },     // kg per set, 0 for bodyweight/cardio
    durationMinutes: { type: Number, default: 0 }, // for cardio-style entries
    category: { type: String },          // e.g. Strength, Cardio, Stretching
}, { _id: false });

const workoutLogSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },
    title: { type: String, default: 'Workout' },
    exercises: { type: [exerciseEntrySchema], default: [] },
    totalDurationMinutes: { type: Number, default: 0 },
    caloriesBurned: { type: Number, default: 0 },
    loggedAt: { type: Date, default: Date.now }
}, {
    collection: 'workoutlogs'
});

workoutLogSchema.index({ userId: 1, loggedAt: -1 });

module.exports = mongoose.model('WorkoutLog', workoutLogSchema);
