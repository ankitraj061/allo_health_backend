// routes/scheduleRoutes.ts
import express from 'express';
import { PrismaClient, DiseaseType } from '@prisma/client';
import { AuthRequest } from '../middleware/authMiddleware.js';
import { checkAuth } from '../middleware/authMiddleware.js';

const router = express.Router();
const prisma = new PrismaClient();

router.use(checkAuth);

// Get all schedules overview
router.get('/overview', async (req: AuthRequest, res) => {
  try {
    const { date } = req.query;
    const targetDate = date ? new Date(date as string) : new Date();
    const dayOfWeek = targetDate.toLocaleDateString('en-US', { weekday: 'short' });

    const doctorsWithSchedules = await prisma.doctor.findMany({
      include: {
        workingDays: {
          where: { dayOfWeek }
        },
        appointments: {
          where: {
            dateTime: {
              gte: new Date(targetDate.setHours(0, 0, 0, 0)),
              lt: new Date(targetDate.setHours(23, 59, 59, 999))
            }
          },
          include: {
            patient: {
              select: { name: true, phone: true }
            }
          }
        },
        leaves: {
          where: {
            leaveDate: targetDate
          }
        },
        queues: {
          where: {
            status: { in: ['WAITING', 'WITH_DOCTOR'] }
          },
          include: {
            patient: {
              select: { name: true, phone: true }
            }
          }
        }
      },
      orderBy: { name: 'asc' }
    });

    res.status(200).json({
      success: true,
      data: doctorsWithSchedules,
      date: targetDate,
      dayOfWeek,
      message: 'Schedules overview retrieved successfully'
    });
  } catch (error) {
    console.error('Get schedules overview error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve schedules overview'
    });
  }
});

// Get available doctors for emergency
router.get('/available-now', async (req: AuthRequest, res) => {
  try {
    const now = new Date();
    const currentTime = now.toTimeString().slice(0, 5);
    const dayOfWeek = now.toLocaleDateString('en-US', { weekday: 'short' });

    const availableDoctors = await prisma.doctor.findMany({
      where: {
        workingDays: {
          some: {
            dayOfWeek,
            startTime: { lte: currentTime },
            endTime: { gt: currentTime }
          }
        },
        leaves: {
          none: {
            leaveDate: {
              equals: new Date(now.setHours(0, 0, 0, 0))
            }
          }
        }
      },
      include: {
        workingDays: {
          where: { dayOfWeek }
        },
        queues: {
          where: {
            status: { in: ['WAITING', 'WITH_DOCTOR'] }
          }
        }
      },
      orderBy: { name: 'asc' }
    });

    res.status(200).json({
      success: true,
      data: availableDoctors,
      count: availableDoctors.length,
      message: 'Available doctors retrieved successfully'
    });
  } catch (error) {
    console.error('Get available doctors error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve available doctors'
    });
  }
});

export default router;
