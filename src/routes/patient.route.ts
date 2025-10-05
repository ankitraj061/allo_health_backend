// routes/patientRoutes.ts
import express from 'express';
import {
  getAllPatients,
  getPatientById,
  createPatient,
  updatePatient,
  deletePatient,
  searchPatients,
  getPatientsByDiseaseType,
  getPatientStatistics
} from '../controllers/patient.controller.js';
import { checkAuth } from '../middleware/authMiddleware.js';

const router = express.Router();

// Apply authentication middleware to all routes
router.use(checkAuth);

// ------------------- MAIN PATIENT ROUTES -------------------

// Get all patients with pagination and filtering
router.get('/', getAllPatients);

// Search patients
router.get('/search', searchPatients);

// Get patient statistics
router.get('/statistics', getPatientStatistics);

// Get patients by disease type
router.get('/disease-type/:diseaseType', getPatientsByDiseaseType);

// Get specific patient by ID
router.get('/:id', getPatientById);

// Create new patient
router.post('/', createPatient);

// Update patient
router.put('/:id', updatePatient);

// Delete patient
router.delete('/:id', deletePatient);

export default router;
