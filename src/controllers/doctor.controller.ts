// controllers/doctorController.ts
import { Request, Response } from 'express';
import { PrismaClient, DiseaseType } from '@prisma/client';
import { AuthRequest } from '../middleware/authMiddleware.js';

const prisma = new PrismaClient();

// ------------------- GET ALL DOCTORS -------------------
export const getAllDoctors = async (req: AuthRequest, res: Response) => {
  try {
    const doctors = await prisma.doctor.findMany({
      include: {
        workingDays: {
          orderBy: { dayOfWeek: 'asc' }
        },
        appointments: {
          where: {
            dateTime: {
              gte: new Date()
            },
            status: { in: ['BOOKED', 'IN_PROGRESS'] }
          }
        },
        leaves: {
          where: {
            leaveDate: {
              gte: new Date()
            }
          }
        },
        _count: {
          select: {
            appointments: true,
            queues: true
          }
        }
      },
      orderBy: { name: 'asc' }
    });

    res.status(200).json({
      success: true,
      data: doctors,
      count: doctors.length,
      message: 'Doctors retrieved successfully'
    });
  } catch (error) {
    console.error('Get doctors error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve doctors'
    });
  }
};

// ------------------- GET DOCTOR BY ID -------------------
export const getDoctorById = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const doctorId = parseInt(id);

    if (isNaN(doctorId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid doctor ID'
      });
    }

    const doctor = await prisma.doctor.findUnique({
      where: { id: doctorId },
      include: {
        workingDays: {
          orderBy: { dayOfWeek: 'asc' }
        },
        appointments: {
          include: {
            patient: {
              select: { id: true, name: true, phone: true, diseaseType: true }
            }
          },
          orderBy: { dateTime: 'desc' },
          take: 10
        },
        leaves: {
          orderBy: { leaveDate: 'desc' },
          take: 5
        },
        queues: {
          where: { status: { in: ['WAITING', 'WITH_DOCTOR'] } },
          include: {
            patient: {
              select: { id: true, name: true, phone: true }
            }
          }
        },
        _count: {
          select: {
            appointments: true,
            queues: true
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

    res.status(200).json({
      success: true,
      data: doctor,
      message: 'Doctor retrieved successfully'
    });
  } catch (error) {
    console.error('Get doctor error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve doctor'
    });
  }
};

// ------------------- ADD NEW DOCTOR -------------------
export const addNewDoctor = async (req: AuthRequest, res: Response) => {
  try {
    const {
      name,
      specialization,
      gender,
      location,
      timePerPatient,
      workingDays
    } = req.body;

    // Validation
    if (!name || !specialization || !gender || !location) {
      return res.status(400).json({
        success: false,
        message: 'Name, specialization, gender, and location are required'
      });
    }

    // Validate specialization
    if (!Object.values(DiseaseType).includes(specialization)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid specialization'
      });
    }

    const newDoctor = await prisma.doctor.create({
      data: {
        name,
        specialization,
        gender,
        location,
        timePerPatient: timePerPatient || 15,
        workingDays: workingDays ? {
          create: workingDays.map((day: any) => ({
            dayOfWeek: day.dayOfWeek,
            startTime: day.startTime,
            endTime: day.endTime,
            breakStart: day.breakStart || null,
            breakEnd: day.breakEnd || null
          }))
        } : undefined
      },
      include: {
        workingDays: true
      }
    });

    res.status(201).json({
      success: true,
      data: newDoctor,
      message: 'Doctor added successfully'
    });
  } catch (error) {
    console.error('Add doctor error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to add doctor'
    });
  }
};

// ------------------- UPDATE DOCTOR PROFILE -------------------
export const updateDoctorProfile = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const doctorId = parseInt(id);
    const { name, specialization, gender, location, timePerPatient } = req.body;

    if (isNaN(doctorId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid doctor ID'
      });
    }

    // Check if doctor exists
    const existingDoctor = await prisma.doctor.findUnique({
      where: { id: doctorId }
    });

    if (!existingDoctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor not found'
      });
    }

    // Validate specialization if provided
    if (specialization && !Object.values(DiseaseType).includes(specialization)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid specialization'
      });
    }

    const updatedDoctor = await prisma.doctor.update({
      where: { id: doctorId },
      data: {
        ...(name && { name }),
        ...(specialization && { specialization }),
        ...(gender && { gender }),
        ...(location && { location }),
        ...(timePerPatient && { timePerPatient })
      },
      include: {
        workingDays: true,
        _count: {
          select: {
            appointments: true,
            queues: true
          }
        }
      }
    });

    res.status(200).json({
      success: true,
      data: updatedDoctor,
      message: 'Doctor profile updated successfully'
    });
  } catch (error) {
    console.error('Update doctor error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update doctor profile'
    });
  }
};

// ------------------- UPDATE/ADD WORKING DAYS -------------------
export const updateDoctorWorkingDays = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const doctorId = parseInt(id);
    const { workingDays } = req.body;

    if (isNaN(doctorId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid doctor ID'
      });
    }

    if (!workingDays || !Array.isArray(workingDays)) {
      return res.status(400).json({
        success: false,
        message: 'Working days array is required'
      });
    }

    // Check if doctor exists
    const existingDoctor = await prisma.doctor.findUnique({
      where: { id: doctorId }
    });

    if (!existingDoctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor not found'
      });
    }

    // Use transaction to update working days
    const result = await prisma.$transaction(async (tx) => {
      // Delete existing working days
      await tx.doctorWorkingDay.deleteMany({
        where: { doctorId }
      });

      // Create new working days
      const newWorkingDays = await tx.doctorWorkingDay.createMany({
        data: workingDays.map((day: any) => ({
          doctorId,
          dayOfWeek: day.dayOfWeek,
          startTime: day.startTime,
          endTime: day.endTime,
          breakStart: day.breakStart || null,
          breakEnd: day.breakEnd || null
        }))
      });

      // Fetch updated doctor with working days
      const updatedDoctor = await tx.doctor.findUnique({
        where: { id: doctorId },
        include: {
          workingDays: {
            orderBy: { dayOfWeek: 'asc' }
          }
        }
      });

      return updatedDoctor;
    });

    res.status(200).json({
      success: true,
      data: result,
      message: 'Doctor working days updated successfully'
    });
  } catch (error) {
    console.error('Update working days error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update working days'
    });
  }
};

// ------------------- ADD DOCTOR LEAVE -------------------
export const addDoctorLeave = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const doctorId = parseInt(id);
    const { leaveDate, reason } = req.body;

    if (isNaN(doctorId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid doctor ID'
      });
    }

    if (!leaveDate) {
      return res.status(400).json({
        success: false,
        message: 'Leave date is required'
      });
    }

    // Check if doctor exists
    const existingDoctor = await prisma.doctor.findUnique({
      where: { id: doctorId }
    });

    if (!existingDoctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor not found'
      });
    }

    // Check if leave already exists for this date
    const existingLeave = await prisma.doctorLeave.findFirst({
      where: {
        doctorId,
        leaveDate: new Date(leaveDate)
      }
    });

    if (existingLeave) {
      return res.status(409).json({
        success: false,
        message: 'Leave already exists for this date'
      });
    }

    const newLeave = await prisma.doctorLeave.create({
      data: {
        doctorId,
        leaveDate: new Date(leaveDate),
        reason: reason || null
      }
    });

    res.status(201).json({
      success: true,
      data: newLeave,
      message: 'Doctor leave added successfully'
    });
  } catch (error) {
    console.error('Add leave error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to add doctor leave'
    });
  }
};

// ------------------- GET DOCTOR SCHEDULES -------------------
export const getDoctorSchedules = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { date } = req.query;
    const doctorId = parseInt(id);

    if (isNaN(doctorId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid doctor ID'
      });
    }

    const targetDate = date ? new Date(date as string) : new Date();
    const dayOfWeek = targetDate.toLocaleDateString('en-US', { weekday: 'short' });

    const doctor = await prisma.doctor.findUnique({
      where: { id: doctorId },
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
              select: { id: true, name: true, phone: true }
            }
          },
          orderBy: { dateTime: 'asc' }
        },
        leaves: {
          where: {
            leaveDate: {
              equals: targetDate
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

    // Generate available time slots
    const availableSlots = generateTimeSlots(
      doctor.workingDays[0], 
      doctor.appointments.map(apt => apt.dateTime),
      doctor.timePerPatient,
      doctor.leaves.length > 0
    );

    res.status(200).json({
      success: true,
      data: {
        doctor: {
          id: doctor.id,
          name: doctor.name,
          specialization: doctor.specialization,
          timePerPatient: doctor.timePerPatient
        },
        date: targetDate,
        dayOfWeek,
        workingDay: doctor.workingDays[0] || null,
        appointments: doctor.appointments,
        leaves: doctor.leaves,
        availableSlots,
        isOnLeave: doctor.leaves.length > 0
      },
      message: 'Doctor schedule retrieved successfully'
    });
  } catch (error) {
    console.error('Get schedule error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve doctor schedule'
    });
  }
};

// ------------------- GET DOCTORS BY SPECIALIZATION -------------------
export const getDoctorsBySpecialization = async (req: AuthRequest, res: Response) => {
  try {
    const { specialization } = req.params;

    if (!Object.values(DiseaseType).includes(specialization as DiseaseType)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid specialization'
      });
    }

    const doctors = await prisma.doctor.findMany({
      where: { specialization: specialization as DiseaseType },
      include: {
        workingDays: true,
        _count: {
          select: {
            appointments: {
              where: {
                dateTime: {
                  gte: new Date()
                },
                status: { in: ['BOOKED', 'IN_PROGRESS'] }
              }
            }
          }
        }
      },
      orderBy: { name: 'asc' }
    });

    res.status(200).json({
      success: true,
      data: doctors,
      count: doctors.length,
      message: `Doctors with specialization ${specialization} retrieved successfully`
    });
  } catch (error) {
    console.error('Get doctors by specialization error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve doctors'
    });
  }
};

// ------------------- DELETE DOCTOR LEAVE -------------------
export const deleteDoctorLeave = async (req: AuthRequest, res: Response) => {
  try {
    const { leaveId } = req.params;
    const leaveIdNum = parseInt(leaveId);

    if (isNaN(leaveIdNum)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid leave ID'
      });
    }

    const existingLeave = await prisma.doctorLeave.findUnique({
      where: { id: leaveIdNum }
    });

    if (!existingLeave) {
      return res.status(404).json({
        success: false,
        message: 'Leave record not found'
      });
    }

    await prisma.doctorLeave.delete({
      where: { id: leaveIdNum }
    });

    res.status(200).json({
      success: true,
      message: 'Doctor leave deleted successfully'
    });
  } catch (error) {
    console.error('Delete leave error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete doctor leave'
    });
  }
};

// ------------------- UTILITY FUNCTION: GENERATE TIME SLOTS -------------------
const generateTimeSlots = (
  workingDay: any,
  bookedTimes: Date[],
  timePerPatient: number,
  isOnLeave: boolean
): string[] => {
  if (!workingDay || isOnLeave) return [];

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
    const isBooked = bookedTimes.some(bookedTime => 
      bookedTime.toTimeString().slice(0, 5) === timeString
    );

    if (!isBreakTime && !isBooked) {
      slots.push(timeString);
    }

    currentTime.setMinutes(currentTime.getMinutes() + timePerPatient);
  }

  return slots;
};
