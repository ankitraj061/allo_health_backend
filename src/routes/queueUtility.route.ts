// routes/queueUtilityRoutes.ts
import express from 'express';
import { PrismaClient, QueueStatus, PriorityLevel } from '@prisma/client';
import { AuthRequest } from '../middleware/authMiddleware.js';
import { checkAuth } from '../middleware/authMiddleware.js';

const router = express.Router();
const prisma = new PrismaClient();

router.use(checkAuth);

// Bulk update queue priorities (only NORMAL and URGENT allowed)
router.put('/bulk-priority', async (req: AuthRequest, res) => {
  try {
    const { queueIds, priorityLevel } = req.body;

    if (!queueIds || !Array.isArray(queueIds) || queueIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Queue IDs array is required'
      });
    }

    // Validate priority level (only NORMAL and URGENT allowed)
    if (!priorityLevel || !Object.values(PriorityLevel).includes(priorityLevel)) {
      return res.status(400).json({
        success: false,
        message: 'Valid priority level is required. Only NORMAL and URGENT are allowed.'
      });
    }

    const updatedQueues = await prisma.queue.updateMany({
      where: {
        id: { in: queueIds.map((id: string) => parseInt(id)) }
      },
      data: { priorityLevel }
    });

    res.status(200).json({
      success: true,
      data: { updatedCount: updatedQueues.count },
      message: `${updatedQueues.count} queue entries updated to ${priorityLevel} priority`
    });
  } catch (error) {
    console.error('Bulk priority update error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to bulk update priorities'
    });
  }
});

// Bulk update queue status
router.put('/bulk-status', async (req: AuthRequest, res) => {
  try {
    const { queueIds, status } = req.body;

    if (!queueIds || !Array.isArray(queueIds) || queueIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Queue IDs array is required'
      });
    }

    if (!status || !Object.values(QueueStatus).includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Valid status is required'
      });
    }

    const updatedQueues = await prisma.queue.updateMany({
      where: {
        id: { in: queueIds.map((id: string) => parseInt(id)) }
      },
      data: { status }
    });

    res.status(200).json({
      success: true,
      data: { updatedCount: updatedQueues.count },
      message: `${updatedQueues.count} queue entries updated to ${status}`
    });
  } catch (error) {
    console.error('Bulk status update error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to bulk update status'
    });
  }
});

// Transfer patient to different doctor
router.put('/transfer/:queueId', async (req: AuthRequest, res) => {
  try {
    const { queueId } = req.params;
    const { newDoctorId, reason } = req.body;

    if (!newDoctorId) {
      return res.status(400).json({
        success: false,
        message: 'New doctor ID is required'
      });
    }

    const existingQueue = await prisma.queue.findUnique({
      where: { id: parseInt(queueId) },
      include: { patient: true, doctor: true }
    });

    if (!existingQueue) {
      return res.status(404).json({
        success: false,
        message: 'Queue entry not found'
      });
    }

    if (existingQueue.status === QueueStatus.WITH_DOCTOR) {
      return res.status(400).json({
        success: false,
        message: 'Cannot transfer patient who is currently with doctor'
      });
    }

    // Verify new doctor exists
    const newDoctor = await prisma.doctor.findUnique({
      where: { id: parseInt(newDoctorId) }
    });

    if (!newDoctor) {
      return res.status(404).json({
        success: false,
        message: 'New doctor not found'
      });
    }

    // Check if patient already in new doctor's queue
    const existingInNewQueue = await prisma.queue.findFirst({
      where: {
        patientId: existingQueue.patientId,
        doctorId: parseInt(newDoctorId),
        status: { in: [QueueStatus.WAITING, QueueStatus.WITH_DOCTOR] }
      }
    });

    if (existingInNewQueue) {
      return res.status(409).json({
        success: false,
        message: 'Patient is already in the new doctor\'s queue'
      });
    }

    const updatedQueue = await prisma.queue.update({
      where: { id: parseInt(queueId) },
      data: {
        doctorId: parseInt(newDoctorId),
        priorityLevel: PriorityLevel.NORMAL, // Reset priority to NORMAL on transfer
      },
      include: {
        patient: true,
        doctor: true
      }
    });

    res.status(200).json({
      success: true,
      data: updatedQueue,
      message: `Patient transferred from ${existingQueue.doctor.name} to ${newDoctor.name}`
    });
  } catch (error) {
    console.error('Transfer patient error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to transfer patient'
    });
  }
});

// Get real-time queue updates
router.get('/realtime/:doctorId', async (req: AuthRequest, res) => {
  try {
    const { doctorId } = req.params;
    
    const currentQueue = await prisma.queue.findMany({
      where: {
        doctorId: parseInt(doctorId),
        status: { in: [QueueStatus.WAITING, QueueStatus.WITH_DOCTOR] }
      },
      include: {
        patient: {
          select: {
            name: true,
            phone: true,
            diseaseType: true
          }
        }
      },
      orderBy: [
        { status: 'asc' },
        { priorityLevel: 'asc' }, // URGENT first, then NORMAL
        { createdAt: 'asc' }
      ]
    });

    // Add real-time information
    const enrichedQueue = currentQueue.map((entry, index) => {
      const waitTime = Date.now() - entry.createdAt.getTime();
      const waitMinutes = Math.floor(waitTime / (1000 * 60));
      
      return {
        id: entry.id,
        patientName: entry.patient.name,
        patientPhone: entry.patient.phone,
        diseaseType: entry.patient.diseaseType,
        status: entry.status,
        priorityLevel: entry.priorityLevel,
        waitMinutes,
        position: entry.status === QueueStatus.WAITING ? 
          currentQueue.filter(q => q.status === QueueStatus.WAITING).findIndex(q => q.id === entry.id) + 1 : 
          null
      };
    });

    res.status(200).json({
      success: true,
      data: {
        timestamp: new Date().toISOString(),
        queue: enrichedQueue,
        totalWaiting: currentQueue.filter(q => q.status === QueueStatus.WAITING).length,
        urgentWaiting: currentQueue.filter(q => 
          q.status === QueueStatus.WAITING && q.priorityLevel === PriorityLevel.URGENT
        ).length,
        normalWaiting: currentQueue.filter(q => 
          q.status === QueueStatus.WAITING && q.priorityLevel === PriorityLevel.NORMAL
        ).length,
        currentPatient: currentQueue.find(q => q.status === QueueStatus.WITH_DOCTOR) || null
      },
      message: 'Real-time queue data retrieved'
    });
  } catch (error) {
    console.error('Real-time queue error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to get real-time queue data'
    });
  }
});

// Skip multiple patients at once
router.put('/bulk-skip', async (req: AuthRequest, res) => {
  try {
    const { queueIds, reason } = req.body;

    if (!queueIds || !Array.isArray(queueIds) || queueIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Queue IDs array is required'
      });
    }

    // Check if any of the patients are currently with doctor
    const patientsWithDoctor = await prisma.queue.findMany({
      where: {
        id: { in: queueIds.map((id: string) => parseInt(id)) },
        status: QueueStatus.WITH_DOCTOR
      }
    });

    if (patientsWithDoctor.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Cannot skip patients who are currently with doctor',
        patientsWithDoctor: patientsWithDoctor.map(p => p.id)
      });
    }

    const updatedQueues = await prisma.queue.updateMany({
      where: {
        id: { in: queueIds.map((id: string) => parseInt(id)) },
        status: { in: [QueueStatus.WAITING] } // Only allow skipping waiting patients
      },
      data: { status: QueueStatus.SKIPPED }
    });

    res.status(200).json({
      success: true,
      data: { 
        skippedCount: updatedQueues.count,
        reason: reason || 'No reason provided'
      },
      message: `${updatedQueues.count} patients skipped successfully`
    });
  } catch (error) {
    console.error('Bulk skip error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to skip patients'
    });
  }
});

// Promote patients to urgent priority
router.put('/promote-urgent', async (req: AuthRequest, res) => {
  try {
    const { queueIds, reason } = req.body;

    if (!queueIds || !Array.isArray(queueIds) || queueIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Queue IDs array is required'
      });
    }

    // Only promote NORMAL priority patients who are WAITING
    const updatedQueues = await prisma.queue.updateMany({
      where: {
        id: { in: queueIds.map((id: string) => parseInt(id)) },
        priorityLevel: PriorityLevel.NORMAL,
        status: QueueStatus.WAITING
      },
      data: { priorityLevel: PriorityLevel.URGENT }
    });

    res.status(200).json({
      success: true,
      data: { 
        promotedCount: updatedQueues.count,
        reason: reason || 'Medical urgency'
      },
      message: `${updatedQueues.count} patients promoted to urgent priority`
    });
  } catch (error) {
    console.error('Promote urgent error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to promote patients to urgent'
    });
  }
});

// Demote patients to normal priority
router.put('/demote-normal', async (req: AuthRequest, res) => {
  try {
    const { queueIds, reason } = req.body;

    if (!queueIds || !Array.isArray(queueIds) || queueIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Queue IDs array is required'
      });
    }

    // Only demote URGENT priority patients who are WAITING
    const updatedQueues = await prisma.queue.updateMany({
      where: {
        id: { in: queueIds.map((id: string) => parseInt(id)) },
        priorityLevel: PriorityLevel.URGENT,
        status: QueueStatus.WAITING
      },
      data: { priorityLevel: PriorityLevel.NORMAL }
    });

    res.status(200).json({
      success: true,
      data: { 
        demotedCount: updatedQueues.count,
        reason: reason || 'Priority reassessment'
      },
      message: `${updatedQueues.count} patients demoted to normal priority`
    });
  } catch (error) {
    console.error('Demote normal error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to demote patients to normal'
    });
  }
});

export default router;
