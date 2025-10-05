// routes/appointmentUtilityRoutes.ts
import express from 'express';
import { PrismaClient, AppointmentStatus } from '@prisma/client';
import { AuthRequest } from '../middleware/authMiddleware.js';
import { checkAuth } from '../middleware/authMiddleware.js';

const router = express.Router();
const prisma = new PrismaClient();

router.use(checkAuth);

// Get appointments calendar view
router.get('/calendar', async (req: AuthRequest, res) => {
  try {
    const { month, year, doctorId } = req.query;
    
    const targetYear = year ? parseInt(year as string) : new Date().getFullYear();
    const targetMonth = month ? parseInt(month as string) - 1 : new Date().getMonth();
    
    const startDate = new Date(targetYear, targetMonth, 1);
    const endDate = new Date(targetYear, targetMonth + 1, 0, 23, 59, 59);

    const where: any = {
      dateTime: {
        gte: startDate,
        lte: endDate
      }
    };

    if (doctorId) {
      where.doctorId = parseInt(doctorId as string);
    }

    const appointments = await prisma.appointment.findMany({
      where,
      include: {
        patient: {
          select: { name: true, phone: true, diseaseType: true }
        },
        doctor: {
          select: { name: true, specialization: true }
        }
      },
      orderBy: { dateTime: 'asc' }
    });

    // Group appointments by date
    const calendar: { [key: string]: any[] } = {};
    appointments.forEach(appointment => {
      const dateKey = appointment.dateTime.toISOString().split('T')[0];
      if (!calendar[dateKey]) {
        calendar[dateKey] = [];
      }
      calendar[dateKey].push(appointment);
    });

    res.status(200).json({
      success: true,
      data: {
        calendar,
        appointments,
        month: targetMonth + 1,
        year: targetYear
      },
      message: 'Calendar appointments retrieved successfully'
    });
  } catch (error) {
    console.error('Get calendar appointments error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve calendar appointments'
    });
  }
});

// Bulk update appointment status
router.put('/bulk-update-status', async (req: AuthRequest, res) => {
  try {
    const { appointmentIds, status } = req.body;

    if (!appointmentIds || !Array.isArray(appointmentIds) || appointmentIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Appointment IDs array is required'
      });
    }

    if (!status || !Object.values(AppointmentStatus).includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Valid status is required'
      });
    }

    const updatedAppointments = await prisma.appointment.updateMany({
      where: {
        id: { in: appointmentIds.map((id: string) => parseInt(id)) }
      },
      data: { status }
    });

    res.status(200).json({
      success: true,
      data: { updatedCount: updatedAppointments.count },
      message: `${updatedAppointments.count} appointments updated to ${status}`
    });
  } catch (error) {
    console.error('Bulk update appointments error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to bulk update appointments'
    });
  }
});

// Get conflicting appointments for rescheduling
router.get('/conflicts/:doctorId/:dateTime', async (req: AuthRequest, res) => {
  try {
    const { doctorId, dateTime } = req.params;
    const { excludeAppointmentId } = req.query;

    const targetDateTime = new Date(dateTime);
    const doctor = await prisma.doctor.findUnique({
      where: { id: parseInt(doctorId) },
      select: { timePerPatient: true }
    });

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor not found'
      });
    }

    // Check for appointments within the time slot range
    const timeBuffer = doctor.timePerPatient; // minutes
    const startRange = new Date(targetDateTime.getTime() - (timeBuffer * 60 * 1000));
    const endRange = new Date(targetDateTime.getTime() + (timeBuffer * 60 * 1000));

    const conflictingAppointments = await prisma.appointment.findMany({
      where: {
        doctorId: parseInt(doctorId),
        dateTime: {
          gte: startRange,
          lte: endRange
        },
        status: { in: ['BOOKED', 'IN_PROGRESS'] },
        ...(excludeAppointmentId && { id: { not: parseInt(excludeAppointmentId as string) } })
      },
      include: {
        patient: {
          select: { name: true, phone: true }
        }
      }
    });

    res.status(200).json({
      success: true,
      data: conflictingAppointments,
      hasConflicts: conflictingAppointments.length > 0,
      message: 'Conflict check completed'
    });
  } catch (error) {
    console.error('Check conflicts error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to check for conflicts'
    });
  }
});

// Get appointment history for patient
router.get('/patient/:patientId/history', async (req: AuthRequest, res) => {
  try {
    const { patientId } = req.params;
    const { limit = 10, status } = req.query;

    const where: any = {
      patientId: parseInt(patientId)
    };

    if (status) {
      where.status = status as AppointmentStatus;
    }

    const appointments = await prisma.appointment.findMany({
      where,
      include: {
        doctor: {
          select: {
            name: true,
            specialization: true,
            location: true
          }
        }
      },
      orderBy: { dateTime: 'desc' },
      take: parseInt(limit as string)
    });

    res.status(200).json({
      success: true,
      data: appointments,
      count: appointments.length,
      message: 'Patient appointment history retrieved successfully'
    });
  } catch (error) {
    console.error('Get patient appointment history error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve appointment history'
    });
  }
});

export default router;
