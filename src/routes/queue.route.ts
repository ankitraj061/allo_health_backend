// routes/queueRoutes.ts
import express from 'express';
import {
  getAllQueues,
  getQueueById,
  addToQueue,
  updateQueueStatus,
  removeFromQueue,
  getDoctorQueue,
  getNextPatient,
  callNextPatient,
  getQueueStatistics
} from '../controllers/queue.controller.js';
import { checkAuth } from '../middleware/authMiddleware.js';

const router = express.Router();

// Apply authentication middleware to all routes
router.use(checkAuth);

// ------------------- QUEUE MANAGEMENT ROUTES -------------------

// Get all queues with filtering and pagination
router.get('/', getAllQueues);

// Get queue statistics
router.get('/statistics', getQueueStatistics);

// Get doctor's queue
router.get('/doctor/:doctorId', getDoctorQueue);

// Get next patient for doctor
router.get('/doctor/:doctorId/next', getNextPatient);

// Call next patient for doctor
router.put('/doctor/:doctorId/call-next', callNextPatient);

// Get specific queue entry by ID
router.get('/:id', getQueueById);

// Add patient to queue
router.post('/', addToQueue);

// Update queue status or priority
router.put('/:id', updateQueueStatus);

// Remove patient from queue
router.delete('/:id', removeFromQueue);

export default router;
