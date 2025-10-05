// routes/patientUtilityRoutes.ts
import express from 'express';
import { PrismaClient, DiseaseType } from '@prisma/client';
import { AuthRequest } from '../middleware/authMiddleware.js';
import { checkAuth } from '../middleware/authMiddleware.js';

const router = express.Router();
const prisma = new PrismaClient();

router.use(checkAuth);

// Get patients currently in queue
router.get('/in-queue', async (req: AuthRequest, res) => {
  try {
    const patientsInQueue = await prisma.patient.findMany({
      where: {
        queues: {
          some: {
            status: { in: ['WAITING', 'WITH_DOCTOR'] }
          }
        }
      },
      include: {
        queues: {
          where: {
            status: { in: ['WAITING', 'WITH_DOCTOR'] }
          },
          include: {
            doctor: {
              select: { name: true, specialization: true }
            }
          }
        }
      },
      orderBy: { name: 'asc' }
    });

    res.status(200).json({
      success: true,
      data: patientsInQueue,
      count: patientsInQueue.length,
      message: 'Patients in queue retrieved successfully'
    });
  } catch (error) {
    console.error('Get patients in queue error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve patients in queue'
    });
  }
});

// Get patients with upcoming appointments
router.get('/upcoming-appointments', async (req: AuthRequest, res) => {
  try {
    const { days = 7 } = req.query;
    const endDate = new Date();
    endDate.setDate(endDate.getDate() + Number(days));

    const patientsWithAppointments = await prisma.patient.findMany({
      where: {
        appointments: {
          some: {
            dateTime: {
              gte: new Date(),
              lte: endDate
            },
            status: { in: ['BOOKED'] }
          }
        }
      },
      include: {
        appointments: {
          where: {
            dateTime: {
              gte: new Date(),
              lte: endDate
            },
            status: { in: ['BOOKED'] }
          },
          include: {
            doctor: {
              select: { name: true, specialization: true }
            }
          },
          orderBy: { dateTime: 'asc' }
        }
      },
      orderBy: { name: 'asc' }
    });

    res.status(200).json({
      success: true,
      data: patientsWithAppointments,
      count: patientsWithAppointments.length,
      message: `Patients with upcoming appointments in next ${days} days`
    });
  } catch (error) {
    console.error('Get patients with upcoming appointments error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve patients with upcoming appointments'
    });
  }
});

// Bulk update patients
router.put('/bulk-update', async (req: AuthRequest, res) => {
  try {
    const { patientIds, updateData } = req.body;

    if (!patientIds || !Array.isArray(patientIds) || patientIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Patient IDs array is required'
      });
    }

    if (!updateData || typeof updateData !== 'object') {
      return res.status(400).json({
        success: false,
        message: 'Update data is required'
      });
    }

    const validUpdateFields = ['diseaseType', 'gender'];
    const filteredUpdateData: any = {};

    // Only allow specific fields to be bulk updated
    Object.keys(updateData).forEach(key => {
      if (validUpdateFields.includes(key)) {
        filteredUpdateData[key] = updateData[key];
      }
    });

    if (Object.keys(filteredUpdateData).length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No valid update fields provided'
      });
    }

    const updatedPatients = await prisma.patient.updateMany({
      where: {
        id: { in: patientIds.map((id: string) => parseInt(id)) }
      },
      data: filteredUpdateData
    });

    res.status(200).json({
      success: true,
      data: { updatedCount: updatedPatients.count },
      message: `${updatedPatients.count} patients updated successfully`
    });
  } catch (error) {
    console.error('Bulk update patients error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to bulk update patients'
    });
  }
});

export default router;
