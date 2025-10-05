// routes/appointmentRoutes.ts
import express from 'express';
import {
  getAllAppointments,
  getAppointmentById,
  createAppointment,
  updateAppointment,
  deleteAppointment,
  getTodaysAppointments,
  getAvailableSlots,
  getAppointmentStatistics
} from '../controllers/appointment.controller.js';
import { checkAuth } from '../middleware/authMiddleware.js';

const router = express.Router();

// Apply authentication middleware to all routes
router.use(checkAuth);

// ------------------- APPOINTMENT MANAGEMENT ROUTES -------------------

// Get all appointments with filtering and pagination
router.get('/', getAllAppointments);

// Get appointment statistics
router.get('/statistics', getAppointmentStatistics);

// Get today's appointments
router.get('/today', getTodaysAppointments);

// Get available time slots for booking
router.get('/available-slots', getAvailableSlots);

// Get specific appointment by ID
router.get('/:id', getAppointmentById);

// Create new appointment
router.post('/', createAppointment);

// Update appointment (reschedule or change status)
router.put('/:id', updateAppointment);

// Delete appointment
router.delete('/:id', deleteAppointment);

export default router;
