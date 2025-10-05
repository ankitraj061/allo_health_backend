// routes/doctorRoutes.ts
import express from 'express';
import {
  getAllDoctors,
  getDoctorById,
  addNewDoctor,
  updateDoctorProfile,
  updateDoctorWorkingDays,
  addDoctorLeave,
  getDoctorSchedules,
  getDoctorsBySpecialization,
  deleteDoctorLeave
} from '../controllers/doctor.controller.js';
import { checkAuth } from '../middleware/authMiddleware.js';

const router = express.Router();

// Apply authentication middleware to all routes
router.use(checkAuth);

// ------------------- DOCTOR MANAGEMENT ROUTES -------------------

// Get all doctors
router.get('/', getAllDoctors);

// Get doctors by specialization
router.get('/specialization/:specialization', getDoctorsBySpecialization);

// Get specific doctor by ID
router.get('/:id', getDoctorById);

// Add new doctor
router.post('/', addNewDoctor);

// Update doctor profile
router.put('/:id', updateDoctorProfile);

// ------------------- WORKING DAYS ROUTES -------------------

// Update/Add doctor working days
router.put('/:id/working-days', updateDoctorWorkingDays);

// Get doctor schedules (with available slots)
router.get('/:id/schedule', getDoctorSchedules);

// ------------------- LEAVE MANAGEMENT ROUTES -------------------

// Add doctor leave
router.post('/:id/leaves', addDoctorLeave);

// Delete doctor leave
router.delete('/leaves/:leaveId', deleteDoctorLeave);

export default router;
