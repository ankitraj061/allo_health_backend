// controllers/appointmentController.ts
import { Request, Response } from 'express';
import { PrismaClient, AppointmentStatus, DiseaseType } from '@prisma/client';
import { AuthRequest } from '../middleware/authMiddleware.js';

const prisma = new PrismaClient();

// ------------------- GET ALL APPOINTMENTS -------------------
export const getAllAppointments = async (req: AuthRequest, res: Response) => {
  try {
    const {
      page = 1,
      limit = 20,
      status,
      doctorId,
      patientId,
      date,
      startDate,
      endDate,
      sortBy = 'dateTime',
      sortOrder = 'asc'
    } = req.query;

    const skip = (Number(page) - 1) * Number(limit);
    const take = Number(limit);

    // Build where clause
    const where: any = {};

    if (status) {
      where.status = status as AppointmentStatus;
    }

    if (doctorId) {
      where.doctorId = parseInt(doctorId as string);
    }

    if (patientId) {
      where.patientId = parseInt(patientId as string);
    }

    if (date) {
      const targetDate = new Date(date as string);
      where.dateTime = {
        gte: new Date(targetDate.setHours(0, 0, 0, 0)),
        lt: new Date(targetDate.setHours(23, 59, 59, 999))
      };
    } else if (startDate && endDate) {
      where.dateTime = {
        gte: new Date(startDate as string),
        lte: new Date(endDate as string)
      };
    } else if (startDate) {
      where.dateTime = {
        gte: new Date(startDate as string)
      };
    } else if (endDate) {
      where.dateTime = {
        lte: new Date(endDate as string)
      };
    }

    // Build orderBy clause
    const orderBy: any = {};
    orderBy[sortBy as string] = sortOrder as string;

    const [appointments, totalCount] = await Promise.all([
      prisma.appointment.findMany({
        where,
        include: {
          patient: {
            select: {
              id: true,
              name: true,
              age: true,
              gender: true,
              phone: true,
              diseaseType: true
            }
          },
          doctor: {
            select: {
              id: true,
              name: true,
              specialization: true,
              location: true,
              timePerPatient: true
            }
          },
          queue: {
            select: {
              id: true,
              status: true,
              priorityLevel: true
            }
          }
        },
        skip,
        take,
        orderBy
      }),
      prisma.appointment.count({ where })
    ]);

    res.status(200).json({
      success: true,
      data: appointments,
      pagination: {
        currentPage: Number(page),
        totalPages: Math.ceil(totalCount / take),
        totalCount,
        hasNext: skip + take < totalCount,
        hasPrev: Number(page) > 1
      },
      message: 'Appointments retrieved successfully'
    });
  } catch (error) {
    console.error('Get appointments error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve appointments'
    });
  }
};

// ------------------- GET APPOINTMENT BY ID -------------------
export const getAppointmentById = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const appointmentId = parseInt(id);

    if (isNaN(appointmentId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid appointment ID'
      });
    }

    const appointment = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        patient: true,
        doctor: {
          include: {
            workingDays: true
          }
        },
        queue: {
          include: {
            doctor: {
              select: { name: true }
            }
          }
        }
      }
    });

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found'
      });
    }

    res.status(200).json({
      success: true,
      data: appointment,
      message: 'Appointment retrieved successfully'
    });
  } catch (error) {
    console.error('Get appointment error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve appointment'
    });
  }
};

// ------------------- CREATE APPOINTMENT -------------------
export const createAppointment = async (req: AuthRequest, res: Response) => {
  try {
    const { patientId, doctorId, dateTime } = req.body;

    // Validation
    if (!patientId || !doctorId || !dateTime) {
      return res.status(400).json({
        success: false,
        message: 'Patient ID, Doctor ID, and appointment date/time are required'
      });
    }

    const appointmentDate = new Date(dateTime);
    
    // Check if appointment is in the past
    if (appointmentDate < new Date()) {
      return res.status(400).json({
        success: false,
        message: 'Cannot schedule appointment in the past'
      });
    }

    // Validate patient exists
    const patient = await prisma.patient.findUnique({
      where: { id: parseInt(patientId) }
    });

    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient not found'
      });
    }

    // Validate doctor exists and get working schedule
    const doctor = await prisma.doctor.findUnique({
      where: { id: parseInt(doctorId) },
      include: {
        workingDays: true,
        leaves: {
          where: {
            leaveDate: {
              // Create a new date object for comparison to avoid mutation
              equals: new Date(appointmentDate.getFullYear(), appointmentDate.getMonth(), appointmentDate.getDate())
            }
          }
        }
      }
    });

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor not found'
      });
    }

    // Check if doctor is on leave
    if (doctor.leaves.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Doctor is on leave on ${appointmentDate.toDateString()}. Reason: ${doctor.leaves[0].reason || 'Not specified'}`
      });
    }

    // Check doctor's working schedule
    const dayOfWeek = appointmentDate.toLocaleDateString('en-US', { weekday: 'short' });
    const workingDay = doctor.workingDays.find(wd => wd.dayOfWeek === dayOfWeek);

    if (!workingDay) {
      return res.status(400).json({
        success: false,
        message: `Doctor does not work on ${dayOfWeek}s`
      });
    }

    console.log('Original appointment date:', appointmentDate);
    console.log('Day of week:', dayOfWeek);

    // Get the appointment time in HH:MM format
    // Use the local time from the appointment date
    const appointmentTime = appointmentDate.toTimeString().slice(0, 5);
    
    console.log('Appointment time:', appointmentTime);
    console.log('Working hours:', workingDay.startTime, 'to', workingDay.endTime);

    // **FIXED**: Correct time validation logic
    // Convert times to minutes for easier comparison
    const timeToMinutes = (time: string): number => {
      const [hours, minutes] = time.split(':').map(Number);
      return hours * 60 + minutes;
    };

    const appointmentMinutes = timeToMinutes(appointmentTime);
    const startMinutes = timeToMinutes(workingDay.startTime);
    const endMinutes = timeToMinutes(workingDay.endTime);

    console.log('Time in minutes:', {
      appointment: appointmentMinutes,
      start: startMinutes,
      end: endMinutes
    });

    // Check if appointment time is within working hours
    if (appointmentMinutes < startMinutes || appointmentMinutes >= endMinutes) {
      return res.status(400).json({
        success: false,
        message: `Appointment time must be between ${workingDay.startTime} and ${workingDay.endTime}. Selected time: ${appointmentTime}`
      });
    }

    // Check if appointment time conflicts with break time
    if (workingDay.breakStart && workingDay.breakEnd) {
      const breakStartMinutes = timeToMinutes(workingDay.breakStart);
      const breakEndMinutes = timeToMinutes(workingDay.breakEnd);

      if (appointmentMinutes >= breakStartMinutes && appointmentMinutes < breakEndMinutes) {
        return res.status(400).json({
          success: false,
          message: `Appointment time conflicts with doctor's break time (${workingDay.breakStart} - ${workingDay.breakEnd})`
        });
      }
    }

    // Check for existing appointments at the same time
    const existingAppointment = await prisma.appointment.findFirst({
      where: {
        doctorId: parseInt(doctorId),
        dateTime: appointmentDate,
        status: { in: ['BOOKED', 'IN_PROGRESS'] }
      }
    });

    if (existingAppointment) {
      return res.status(409).json({
        success: false,
        message: 'This time slot is already booked'
      });
    }

    // Create the appointment
    const newAppointment = await prisma.appointment.create({
      data: {
        patientId: parseInt(patientId),
        doctorId: parseInt(doctorId),
        dateTime: appointmentDate,
        status: 'BOOKED'
      },
      include: {
        patient: {
          select: {
            id: true,
            name: true,
            phone: true,
            diseaseType: true
          }
        },
        doctor: {
          select: {
            id: true,
            name: true,
            specialization: true,
            location: true
          }
        }
      }
    });

    res.status(201).json({
      success: true,
      data: newAppointment,
      message: 'Appointment scheduled successfully'
    });
  } catch (error) {
    console.error('Create appointment error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create appointment'
    });
  }
};


// ------------------- UPDATE APPOINTMENT -------------------
export const updateAppointment = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { dateTime, status } = req.body;
    const appointmentId = parseInt(id);

    if (isNaN(appointmentId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid appointment ID'
      });
    }

    // Get existing appointment
    const existingAppointment = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        doctor: {
          include: {
            workingDays: true,
            leaves: true
          }
        }
      }
    });

    if (!existingAppointment) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found'
      });
    }

    const updateData: any = {};

    // Handle date/time update
    if (dateTime) {
      const newDateTime = new Date(dateTime);
      
      if (newDateTime < new Date()) {
        return res.status(400).json({
          success: false,
          message: 'Cannot reschedule appointment to past time'
        });
      }

      // Validate new time slot
      const dayOfWeek = newDateTime.toLocaleDateString('en-US', { weekday: 'short' });
      const workingDay = existingAppointment.doctor.workingDays.find(wd => wd.dayOfWeek === dayOfWeek);

      if (!workingDay) {
        return res.status(400).json({
          success: false,
          message: `Doctor does not work on ${dayOfWeek}s`
        });
      }

      // Check for doctor leave on new date
      const leaveOnDate = existingAppointment.doctor.leaves.find(leave => 
        leave.leaveDate.toDateString() === newDateTime.toDateString()
      );

      if (leaveOnDate) {
        return res.status(400).json({
          success: false,
          message: `Doctor is on leave on ${newDateTime.toDateString()}`
        });
      }

      // Check for conflicts
      const conflictingAppointment = await prisma.appointment.findFirst({
        where: {
          doctorId: existingAppointment.doctorId,
          dateTime: newDateTime,
          status: { in: ['BOOKED', 'IN_PROGRESS'] },
          id: { not: appointmentId }
        }
      });

      if (conflictingAppointment) {
        return res.status(409).json({
          success: false,
          message: 'New time slot is already booked'
        });
      }

      updateData.dateTime = newDateTime;
    }

    // Handle status update
    if (status) {
      if (!Object.values(AppointmentStatus).includes(status)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid appointment status'
        });
      }
      updateData.status = status;
    }

    const updatedAppointment = await prisma.appointment.update({
      where: { id: appointmentId },
      data: updateData,
      include: {
        patient: {
          select: {
            id: true,
            name: true,
            phone: true,
            diseaseType: true
          }
        },
        doctor: {
          select: {
            id: true,
            name: true,
            specialization: true,
            location: true
          }
        }
      }
    });

    res.status(200).json({
      success: true,
      data: updatedAppointment,
      message: 'Appointment updated successfully'
    });
  } catch (error) {
    console.error('Update appointment error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update appointment'
    });
  }
};

// ------------------- DELETE APPOINTMENT -------------------
export const deleteAppointment = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const appointmentId = parseInt(id);

    if (isNaN(appointmentId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid appointment ID'
      });
    }

    const existingAppointment = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        queue: true
      }
    });

    if (!existingAppointment) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found'
      });
    }

    // Use transaction to delete appointment and related queue entry
    await prisma.$transaction(async (tx) => {
      // Delete related queue entry if exists
      if (existingAppointment.queue) {
        await tx.queue.delete({
          where: { id: existingAppointment.queue.id }
        });
      }

      // Delete appointment
      await tx.appointment.delete({
        where: { id: appointmentId }
      });
    });

    res.status(200).json({
      success: true,
      message: 'Appointment deleted successfully'
    });
  } catch (error) {
    console.error('Delete appointment error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete appointment'
    });
  }
};

// ------------------- GET TODAY'S APPOINTMENTS -------------------
export const getTodaysAppointments = async (req: AuthRequest, res: Response) => {
  try {
    const { doctorId, status } = req.query;
    const today = new Date();
    const startOfDay = new Date(today.setHours(0, 0, 0, 0));
    const endOfDay = new Date(today.setHours(23, 59, 59, 999));

    const where: any = {
      dateTime: {
        gte: startOfDay,
        lte: endOfDay
      }
    };

    if (doctorId) {
      where.doctorId = parseInt(doctorId as string);
    }

    if (status) {
      where.status = status as AppointmentStatus;
    }

    const appointments = await prisma.appointment.findMany({
      where,
      include: {
        patient: {
          select: {
            id: true,
            name: true,
            phone: true,
            age: true,
            gender: true,
            diseaseType: true
          }
        },
        doctor: {
          select: {
            id: true,
            name: true,
            specialization: true,
            location: true
          }
        },
        queue: {
          select: {
            status: true,
            priorityLevel: true
          }
        }
      },
      orderBy: { dateTime: 'asc' }
    });

    res.status(200).json({
      success: true,
      data: appointments,
      count: appointments.length,
      message: 'Today\'s appointments retrieved successfully'
    });
  } catch (error) {
    console.error('Get today\'s appointments error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve today\'s appointments'
    });
  }
};

// ------------------- GET AVAILABLE SLOTS -------------------
export const getAvailableSlots = async (req: AuthRequest, res: Response) => {
  try {
    const { doctorId, date } = req.query;

    if (!doctorId || !date) {
      return res.status(400).json({
        success: false,
        message: 'Doctor ID and date are required'
      });
    }

    const targetDate = new Date(date as string);
    const dayOfWeek = targetDate.toLocaleDateString('en-US', { weekday: 'short' });

    const doctor = await prisma.doctor.findUnique({
      where: { id: parseInt(doctorId as string) },
      include: {
        workingDays: {
          where: { dayOfWeek }
        },
        appointments: {
          where: {
            dateTime: {
              gte: new Date(targetDate.setHours(0, 0, 0, 0)),
              lt: new Date(targetDate.setHours(23, 59, 59, 999))
            },
            status: { in: ['BOOKED', 'IN_PROGRESS'] }
          }
        },
        leaves: {
          where: {
            leaveDate: targetDate
          }
        }
      }
    });

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor not found'
      });
    }

    if (doctor.leaves.length > 0) {
      return res.status(200).json({
        success: true,
        data: {
          availableSlots: [],
          isOnLeave: true,
          leaveReason: doctor.leaves[0].reason
        },
        message: 'Doctor is on leave on this date'
      });
    }

    if (!doctor.workingDays.length) {
      return res.status(200).json({
        success: true,
        data: {
          availableSlots: [],
          isWorkingDay: false
        },
        message: 'Doctor does not work on this day'
      });
    }

    // Generate available slots
    const workingDay = doctor.workingDays[0];
    const bookedTimes = doctor.appointments.map(apt => apt.dateTime.toTimeString().slice(0, 5));
    const availableSlots = generateTimeSlots(workingDay, bookedTimes, doctor.timePerPatient);

    res.status(200).json({
      success: true,
      data: {
        availableSlots,
        workingHours: {
          start: workingDay.startTime,
          end: workingDay.endTime,
          breakStart: workingDay.breakStart,
          breakEnd: workingDay.breakEnd
        },
        timePerPatient: doctor.timePerPatient,
        bookedSlots: bookedTimes
      },
      message: 'Available slots retrieved successfully'
    });
  } catch (error) {
    console.error('Get available slots error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve available slots'
    });
  }
};

// ------------------- APPOINTMENT STATISTICS -------------------
export const getAppointmentStatistics = async (req: AuthRequest, res: Response) => {
  try {
    const { startDate, endDate } = req.query;
    
    const dateFilter: any = {};
    if (startDate && endDate) {
      dateFilter.dateTime = {
        gte: new Date(startDate as string),
        lte: new Date(endDate as string)
      };
    }

    const [
      totalAppointments,
      statusStats,
      todayAppointments,
      upcomingAppointments,
      doctorStats,
      diseaseTypeStats
    ] = await Promise.all([
      prisma.appointment.count({ where: dateFilter }),
      
      prisma.appointment.groupBy({
        by: ['status'],
        _count: { status: true },
        where: dateFilter
      }),
      
      prisma.appointment.count({
        where: {
          dateTime: {
            gte: new Date(new Date().setHours(0, 0, 0, 0)),
            lt: new Date(new Date().setHours(23, 59, 59, 999))
          }
        }
      }),
      
      prisma.appointment.count({
        where: {
          dateTime: { gt: new Date() },
          status: 'BOOKED'
        }
      }),
      
      prisma.appointment.groupBy({
        by: ['doctorId'],
        _count: { doctorId: true },
        where: dateFilter,
        orderBy: { _count: { doctorId: 'desc' } },
        take: 5
      }),
      
      prisma.$queryRaw`
        SELECT p.diseaseType, COUNT(*) as count
        FROM Appointment a
        JOIN Patient p ON a.patientId = p.id
        ${startDate && endDate ? `WHERE a.dateTime >= ${startDate} AND a.dateTime <= ${endDate}` : ''}
        GROUP BY p.diseaseType
        ORDER BY count DESC
      `
    ]);

    // Get doctor names for stats
    const doctorIds = doctorStats.map(stat => stat.doctorId);
    const doctors = await prisma.doctor.findMany({
      where: { id: { in: doctorIds } },
      select: { id: true, name: true, specialization: true }
    });

    const doctorStatsWithNames = doctorStats.map(stat => {
      const doctor = doctors.find(d => d.id === stat.doctorId);
      return {
        ...stat,
        doctorName: doctor?.name || 'Unknown',
        specialization: doctor?.specialization || 'Unknown'
      };
    });

    res.status(200).json({
      success: true,
      data: {
        totalAppointments,
        statusStats,
        todayAppointments,
        upcomingAppointments,
        doctorStats: doctorStatsWithNames,
        diseaseTypeStats
      },
      message: 'Appointment statistics retrieved successfully'
    });
  } catch (error) {
    console.error('Get appointment statistics error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve appointment statistics'
    });
  }
};

// ------------------- UTILITY FUNCTION: GENERATE TIME SLOTS -------------------
const generateTimeSlots = (workingDay: any, bookedTimes: string[], timePerPatient: number): string[] => {
  const slots: string[] = [];
  const [startHour, startMinute] = workingDay.startTime.split(':').map(Number);
  const [endHour, endMinute] = workingDay.endTime.split(':').map(Number);
  
  let currentTime = new Date();
  currentTime.setHours(startHour, startMinute, 0, 0);
  
  const endTime = new Date();
  endTime.setHours(endHour, endMinute, 0, 0);

  while (currentTime < endTime) {
    const timeString = currentTime.toTimeString().slice(0, 5);
    
    // Check if slot is during break time
    const isBreakTime = workingDay.breakStart && workingDay.breakEnd && 
      timeString >= workingDay.breakStart && timeString < workingDay.breakEnd;
    
    // Check if slot is already booked
    const isBooked = bookedTimes.includes(timeString);

    if (!isBreakTime && !isBooked) {
      slots.push(timeString);
    }

    currentTime.setMinutes(currentTime.getMinutes() + timePerPatient);
  }

  return slots;
};
