// controllers/queueController.ts
import { Request, Response } from 'express';
import { PrismaClient, QueueStatus, PriorityLevel } from '@prisma/client';
import { AuthRequest } from '../middleware/authMiddleware.js';

const prisma = new PrismaClient();

// ------------------- GET ALL QUEUES -------------------
export const getAllQueues = async (req: AuthRequest, res: Response) => {
  try {
    const {
      page = 1,
      limit = 50,
      status,
      doctorId,
      patientId,
      priorityLevel,
      date,
      sortBy = 'createdAt',
      sortOrder = 'asc'
    } = req.query;

    const skip = (Number(page) - 1) * Number(limit);
    const take = Number(limit);

    // Build where clause
    const where: any = {};

    if (status) {
      where.status = status as QueueStatus;
    }

    if (doctorId) {
      where.doctorId = parseInt(doctorId as string);
    }

    if (patientId) {
      where.patientId = parseInt(patientId as string);
    }

    if (priorityLevel) {
      where.priorityLevel = priorityLevel as PriorityLevel;
    }

    if (date) {
      const targetDate = new Date(date as string);
      where.createdAt = {
        gte: new Date(targetDate.setHours(0, 0, 0, 0)),
        lt: new Date(targetDate.setHours(23, 59, 59, 999))
      };
    }

    // Build orderBy clause
    const orderBy: any = {};
    if (sortBy === 'priority') {
      // Custom priority ordering: URGENT > NORMAL
      orderBy.priorityLevel = sortOrder === 'asc' ? 'desc' : 'asc';
    } else if (sortBy === 'waitTime') {
      orderBy.createdAt = sortOrder === 'asc' ? 'asc' : 'desc';
    } else {
      orderBy[sortBy as string] = sortOrder as string;
    }

    const [queues, totalCount] = await Promise.all([
      prisma.queue.findMany({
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
          appointment: {
            select: {
              id: true,
              dateTime: true,
              status: true
            }
          }
        },
        skip,
        take,
        orderBy
      }),
      prisma.queue.count({ where })
    ]);

    // Calculate wait times and position in queue
    const enrichedQueues = queues.map((queue, index) => {
      const waitTime = Date.now() - queue.createdAt.getTime();
      const waitMinutes = Math.floor(waitTime / (1000 * 60));
      
      // Calculate position in doctor's queue for waiting patients
      let queuePosition = null;
      if (queue.status === QueueStatus.WAITING) {
        const doctorWaitingQueues = queues.filter(q => 
          q.doctorId === queue.doctorId && 
          q.status === QueueStatus.WAITING &&
          q.createdAt <= queue.createdAt
        );
        queuePosition = doctorWaitingQueues.length;
      }

      return {
        ...queue,
        waitTimeMinutes: waitMinutes,
        queuePosition
      };
    });

    res.status(200).json({
      success: true,
      data: enrichedQueues,
      pagination: {
        currentPage: Number(page),
        totalPages: Math.ceil(totalCount / take),
        totalCount,
        hasNext: skip + take < totalCount,
        hasPrev: Number(page) > 1
      },
      message: 'Queues retrieved successfully'
    });
  } catch (error) {
    console.error('Get queues error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve queues'
    });
  }
};

// ------------------- GET QUEUE BY ID -------------------
export const getQueueById = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const queueId = parseInt(id);

    if (isNaN(queueId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid queue ID'
      });
    }

    const queue = await prisma.queue.findUnique({
      where: { id: queueId },
      include: {
        patient: true,
        doctor: {
          include: {
            workingDays: true
          }
        },
        appointment: true
      }
    });

    if (!queue) {
      return res.status(404).json({
        success: false,
        message: 'Queue entry not found'
      });
    }

    // Calculate wait time and position
    const waitTime = Date.now() - queue.createdAt.getTime();
    const waitMinutes = Math.floor(waitTime / (1000 * 60));

    let queuePosition = null;
    if (queue.status === QueueStatus.WAITING) {
      const doctorWaitingQueues = await prisma.queue.count({
        where: {
          doctorId: queue.doctorId,
          status: QueueStatus.WAITING,
          createdAt: { lte: queue.createdAt }
        }
      });
      queuePosition = doctorWaitingQueues;
    }

    const enrichedQueue = {
      ...queue,
      waitTimeMinutes: waitMinutes,
      queuePosition
    };

    res.status(200).json({
      success: true,
      data: enrichedQueue,
      message: 'Queue entry retrieved successfully'
    });
  } catch (error) {
    console.error('Get queue error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve queue entry'
    });
  }
};

// ------------------- ADD PATIENT TO QUEUE -------------------
export const addToQueue = async (req: AuthRequest, res: Response) => {
  try {
    const { patientId, doctorId, priorityLevel = 'NORMAL', appointmentId } = req.body;

    // Validation
    if (!patientId || !doctorId) {
      return res.status(400).json({
        success: false,
        message: 'Patient ID and Doctor ID are required'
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

    // Validate doctor exists
    const doctor = await prisma.doctor.findUnique({
      where: { id: parseInt(doctorId) }
    });

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor not found'
      });
    }

    // Check if patient is already in queue for this doctor
    const existingQueue = await prisma.queue.findFirst({
      where: {
        patientId: parseInt(patientId),
        doctorId: parseInt(doctorId),
        status: { in: [QueueStatus.WAITING, QueueStatus.WITH_DOCTOR] }
      }
    });

    if (existingQueue) {
      return res.status(409).json({
        success: false,
        message: 'Patient is already in queue for this doctor',
        existingQueue: {
          id: existingQueue.id,
          status: existingQueue.status,
          priorityLevel: existingQueue.priorityLevel
        }
      });
    }

    // Validate appointment if provided
    let appointment = null;
    if (appointmentId) {
      appointment = await prisma.appointment.findUnique({
        where: { id: parseInt(appointmentId) }
      });

      if (!appointment) {
        return res.status(404).json({
          success: false,
          message: 'Appointment not found'
        });
      }

      if (appointment.patientId !== parseInt(patientId) || appointment.doctorId !== parseInt(doctorId)) {
        return res.status(400).json({
          success: false,
          message: 'Appointment does not match patient and doctor'
        });
      }
    }

    // Validate priority level (only NORMAL and URGENT allowed)
    if (!Object.values(PriorityLevel).includes(priorityLevel)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid priority level. Only NORMAL and URGENT are allowed.'
      });
    }

    // Create queue entry
    const newQueueEntry = await prisma.queue.create({
      data: {
        patientId: parseInt(patientId),
        doctorId: parseInt(doctorId),
        priorityLevel,
        status: QueueStatus.WAITING,
        ...(appointmentId && { appointmentId: parseInt(appointmentId) })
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
        },
        appointment: {
          select: {
            id: true,
            dateTime: true
          }
        }
      }
    });

    // Get queue position
    const queuePosition = await prisma.queue.count({
      where: {
        doctorId: parseInt(doctorId),
        status: QueueStatus.WAITING,
        createdAt: { lte: newQueueEntry.createdAt }
      }
    });

    res.status(201).json({
      success: true,
      data: {
        ...newQueueEntry,
        queuePosition,
        waitTimeMinutes: 0
      },
      message: 'Patient added to queue successfully'
    });
  } catch (error) {
    console.error('Add to queue error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to add patient to queue'
    });
  }
};

// ------------------- UPDATE QUEUE STATUS -------------------
export const updateQueueStatus = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { status, priorityLevel } = req.body;
    const queueId = parseInt(id);

    if (isNaN(queueId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid queue ID'
      });
    }

    const existingQueue = await prisma.queue.findUnique({
      where: { id: queueId },
      include: {
        patient: true,
        doctor: true,
        appointment: true
      }
    });

    if (!existingQueue) {
      return res.status(404).json({
        success: false,
        message: 'Queue entry not found'
      });
    }

    const updateData: any = {};

    // Handle status update
    if (status) {
      if (!Object.values(QueueStatus).includes(status)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid queue status'
        });
      }

      updateData.status = status;

      // If moving to WITH_DOCTOR, ensure only one patient is with doctor at a time
      if (status === QueueStatus.WITH_DOCTOR) {
        const currentWithDoctor = await prisma.queue.findFirst({
          where: {
            doctorId: existingQueue.doctorId,
            status: QueueStatus.WITH_DOCTOR,
            id: { not: queueId }
          }
        });

        if (currentWithDoctor) {
          return res.status(400).json({
            success: false,
            message: 'Another patient is already with this doctor',
            currentPatient: {
              id: currentWithDoctor.patientId,
              queueId: currentWithDoctor.id
            }
          });
        }
      }
    }

    // Handle priority level update (only NORMAL and URGENT allowed)
    if (priorityLevel) {
      if (!Object.values(PriorityLevel).includes(priorityLevel)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid priority level. Only NORMAL and URGENT are allowed.'
        });
      }
      updateData.priorityLevel = priorityLevel;
    }

    const updatedQueue = await prisma.queue.update({
      where: { id: queueId },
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
        },
        appointment: {
          select: {
            id: true,
            dateTime: true,
            status: true
          }
        }
      }
    });

    // If associated with an appointment, update appointment status
    if (updatedQueue.appointment && status) {
      let appointmentStatus = updatedQueue.appointment.status;
      
      if (status === QueueStatus.WITH_DOCTOR) {
        appointmentStatus = 'IN_PROGRESS';
      } else if (status === QueueStatus.COMPLETED) {
        appointmentStatus = 'COMPLETED';
      } else if (status === QueueStatus.SKIPPED) {
        appointmentStatus = 'CANCELLED';
      }

      await prisma.appointment.update({
        where: { id: updatedQueue.appointment.id },
        data: { status: appointmentStatus }
      });
    }

    res.status(200).json({
      success: true,
      data: updatedQueue,
      message: 'Queue status updated successfully'
    });
  } catch (error) {
    console.error('Update queue status error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update queue status'
    });
  }
};

// ------------------- REMOVE FROM QUEUE -------------------
export const removeFromQueue = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const queueId = parseInt(id);

    if (isNaN(queueId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid queue ID'
      });
    }

    const existingQueue = await prisma.queue.findUnique({
      where: { id: queueId },
      include: {
        appointment: true
      }
    });

    if (!existingQueue) {
      return res.status(404).json({
        success: false,
        message: 'Queue entry not found'
      });
    }

    // Don't allow removal if patient is currently with doctor
    if (existingQueue.status === QueueStatus.WITH_DOCTOR) {
      return res.status(400).json({
        success: false,
        message: 'Cannot remove patient who is currently with doctor. Complete or skip the consultation first.'
      });
    }

    await prisma.queue.delete({
      where: { id: queueId }
    });

    res.status(200).json({
      success: true,
      message: 'Patient removed from queue successfully'
    });
  } catch (error) {
    console.error('Remove from queue error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to remove patient from queue'
    });
  }
};

// ------------------- GET DOCTOR'S QUEUE -------------------
export const getDoctorQueue = async (req: AuthRequest, res: Response) => {
  try {
    const { doctorId } = req.params;
    const { status, date } = req.query;

    if (isNaN(parseInt(doctorId))) {
      return res.status(400).json({
        success: false,
        message: 'Invalid doctor ID'
      });
    }

    // Verify doctor exists
    const doctor = await prisma.doctor.findUnique({
      where: { id: parseInt(doctorId) }
    });

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor not found'
      });
    }

    const where: any = {
      doctorId: parseInt(doctorId)
    };

    if (status) {
      where.status = status as QueueStatus;
    }

    if (date) {
      const targetDate = new Date(date as string);
      where.createdAt = {
        gte: new Date(targetDate.setHours(0, 0, 0, 0)),
        lt: new Date(targetDate.setHours(23, 59, 59, 999))
      };
    } else {
      // Default to today's queue
      const today = new Date();
      where.createdAt = {
        gte: new Date(today.setHours(0, 0, 0, 0)),
        lt: new Date(today.setHours(23, 59, 59, 999))
      };
    }

    const queue = await prisma.queue.findMany({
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
        appointment: {
          select: {
            id: true,
            dateTime: true,
            status: true
          }
        }
      },
      orderBy: [
        { status: 'asc' }, // WITH_DOCTOR first, then WAITING
        { priorityLevel: 'asc' }, // URGENT first, then NORMAL
        { createdAt: 'asc' } // First come, first served within same priority
      ]
    });

    // Add position and wait time information
    const enrichedQueue = queue.map((entry, index) => {
      const waitTime = Date.now() - entry.createdAt.getTime();
      const waitMinutes = Math.floor(waitTime / (1000 * 60));
      
      let position = null;
      if (entry.status === QueueStatus.WAITING) {
        const waitingEntries = queue.filter(q => q.status === QueueStatus.WAITING);
        position = waitingEntries.findIndex(q => q.id === entry.id) + 1;
      }

      return {
        ...entry,
        waitTimeMinutes: waitMinutes,
        queuePosition: position
      };
    });

    // Queue statistics - Updated for only NORMAL and URGENT priorities
    const stats = {
      total: queue.length,
      waiting: queue.filter(q => q.status === QueueStatus.WAITING).length,
      withDoctor: queue.filter(q => q.status === QueueStatus.WITH_DOCTOR).length,
      completed: queue.filter(q => q.status === QueueStatus.COMPLETED).length,
      skipped: queue.filter(q => q.status === QueueStatus.SKIPPED).length,
      urgent: queue.filter(q => q.priorityLevel === PriorityLevel.URGENT).length,
      normal: queue.filter(q => q.priorityLevel === PriorityLevel.NORMAL).length,
      averageWaitTime: queue.length > 0 ? 
        Math.floor(queue.reduce((sum, entry) => {
          const waitTime = Date.now() - entry.createdAt.getTime();
          return sum + Math.floor(waitTime / (1000 * 60));
        }, 0) / queue.length) : 0
    };

    res.status(200).json({
      success: true,
      data: {
        doctor: {
          id: doctor.id,
          name: doctor.name,
          specialization: doctor.specialization,
          location: doctor.location
        },
        queue: enrichedQueue,
        stats
      },
      message: 'Doctor queue retrieved successfully'
    });
  } catch (error) {
    console.error('Get doctor queue error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve doctor queue'
    });
  }
};

// ------------------- GET NEXT PATIENT -------------------
export const getNextPatient = async (req: AuthRequest, res: Response) => {
  try {
    const { doctorId } = req.params;

    if (isNaN(parseInt(doctorId))) {
      return res.status(400).json({
        success: false,
        message: 'Invalid doctor ID'
      });
    }

    // Find the next patient in queue (URGENT priority first, then earliest arrival)
    const nextPatient = await prisma.queue.findFirst({
      where: {
        doctorId: parseInt(doctorId),
        status: QueueStatus.WAITING
      },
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
        appointment: {
          select: {
            id: true,
            dateTime: true
          }
        }
      },
      orderBy: [
        { priorityLevel: 'asc' }, // URGENT (0) comes before NORMAL (1)
        { createdAt: 'asc' } // First come, first served within same priority
      ]
    });

    if (!nextPatient) {
      return res.status(404).json({
        success: false,
        message: 'No patients waiting in queue'
      });
    }

    // Calculate wait time
    const waitTime = Date.now() - nextPatient.createdAt.getTime();
    const waitMinutes = Math.floor(waitTime / (1000 * 60));

    res.status(200).json({
      success: true,
      data: {
        ...nextPatient,
        waitTimeMinutes: waitMinutes
      },
      message: 'Next patient retrieved successfully'
    });
  } catch (error) {
    console.error('Get next patient error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to get next patient'
    });
  }
};

// ------------------- CALL NEXT PATIENT -------------------
export const callNextPatient = async (req: AuthRequest, res: Response) => {
  try {
    const { doctorId } = req.params;

    if (isNaN(parseInt(doctorId))) {
      return res.status(400).json({
        success: false,
        message: 'Invalid doctor ID'
      });
    }

    // Check if doctor already has a patient
    const currentPatient = await prisma.queue.findFirst({
      where: {
        doctorId: parseInt(doctorId),
        status: QueueStatus.WITH_DOCTOR
      }
    });

    if (currentPatient) {
      return res.status(400).json({
        success: false,
        message: 'Doctor already has a patient. Complete current consultation first.',
        currentPatient: currentPatient.id
      });
    }

    // Find next patient (URGENT priority first)
    const nextPatient = await prisma.queue.findFirst({
      where: {
        doctorId: parseInt(doctorId),
        status: QueueStatus.WAITING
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
        appointment: true
      },
      orderBy: [
        { priorityLevel: 'asc' }, // URGENT first
        { createdAt: 'asc' } // First come, first served within same priority
      ]
    });

    if (!nextPatient) {
      return res.status(404).json({
        success: false,
        message: 'No patients waiting in queue'
      });
    }

    // Update patient status to WITH_DOCTOR
    const updatedQueue = await prisma.queue.update({
      where: { id: nextPatient.id },
      data: { status: QueueStatus.WITH_DOCTOR },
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
            specialization: true
          }
        },
        appointment: {
          select: {
            id: true,
            dateTime: true
          }
        }
      }
    });

    // Update appointment status if exists
    if (nextPatient.appointment) {
      await prisma.appointment.update({
        where: { id: nextPatient.appointment.id },
        data: { status: 'IN_PROGRESS' }
      });
    }

    res.status(200).json({
      success: true,
      data: updatedQueue,
      message: 'Next patient called successfully'
    });
  } catch (error) {
    console.error('Call next patient error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to call next patient'
    });
  }
};

// ------------------- GET QUEUE STATISTICS -------------------
export const getQueueStatistics = async (req: AuthRequest, res: Response) => {
  try {
    const { date, doctorId } = req.query;
    
    const dateFilter: any = {};
    if (date) {
      const targetDate = new Date(date as string);
      dateFilter.createdAt = {
        gte: new Date(targetDate.setHours(0, 0, 0, 0)),
        lt: new Date(targetDate.setHours(23, 59, 59, 999))
      };
    } else {
      // Default to today
      const today = new Date();
      dateFilter.createdAt = {
        gte: new Date(today.setHours(0, 0, 0, 0)),
        lt: new Date(today.setHours(23, 59, 59, 999))
      };
    }

    const where: any = { ...dateFilter };
    if (doctorId) {
      where.doctorId = parseInt(doctorId as string);
    }

    const [
      totalQueues,
      statusStats,
      priorityStats,
      doctorStats,
      allQueues
    ] = await Promise.all([
      // Total queue entries
      prisma.queue.count({ where }),
      
      // Status breakdown
      prisma.queue.groupBy({
        by: ['status'],
        _count: { status: true },
        where
      }),
      
      // Priority breakdown (only NORMAL and URGENT)
      prisma.queue.groupBy({
        by: ['priorityLevel'],
        _count: { priorityLevel: true },
        where
      }),
      
      // Top 5 doctors by queue volume
      prisma.queue.groupBy({
        by: ['doctorId'],
        _count: { doctorId: true },
        where,
        orderBy: { _count: { doctorId: 'desc' } },
        take: 5
      }),

      // Get all queues for calculations
      prisma.queue.findMany({
        where,
        select: {
          id: true,
          createdAt: true,
          status: true,
          priorityLevel: true
        }
      })
    ]);

    // Get doctor names for doctor stats
    const doctorIds = doctorStats.map(stat => stat.doctorId);
    const doctors = await prisma.doctor.findMany({
      where: { id: { in: doctorIds } },
      select: { id: true, name: true, specialization: true }
    });

    // Enrich doctor stats with names
    const doctorStatsWithNames = doctorStats.map(stat => {
      const doctor = doctors.find(d => d.id === stat.doctorId);
      return {
        doctorId: stat.doctorId,
        doctorName: doctor?.name || 'Unknown',
        specialization: doctor?.specialization || 'Unknown',
        queueCount: stat._count.doctorId
      };
    });

    // Calculate current wait times for all queues
    const waitTimeStats = allQueues.reduce((acc: any, queue) => {
      const currentWaitTime = Date.now() - queue.createdAt.getTime();
      const currentWaitMinutes = Math.floor(currentWaitTime / (1000 * 60));
      
      const statusKey = queue.status.toLowerCase();
      if (!acc[statusKey]) {
        acc[statusKey] = { total: 0, count: 0, times: [] };
      }
      acc[statusKey].total += currentWaitMinutes;
      acc[statusKey].count += 1;
      acc[statusKey].times.push(currentWaitMinutes);
      
      return acc;
    }, {});

    // Calculate averages and additional metrics
    Object.keys(waitTimeStats).forEach(status => {
      const stats = waitTimeStats[status];
      if (stats.count > 0) {
        stats.average = Math.floor(stats.total / stats.count);
        
        // Calculate median wait time
        const sortedTimes = stats.times.sort((a: number, b: number) => a - b);
        const mid = Math.floor(sortedTimes.length / 2);
        stats.median = sortedTimes.length % 2 === 0 
          ? Math.floor((sortedTimes[mid - 1] + sortedTimes[mid]) / 2)
          : sortedTimes[mid];
        
        stats.max = Math.max(...stats.times);
        stats.min = Math.min(...stats.times);
      }
      
      delete stats.times;
    });

    // Additional insights - Updated for NORMAL and URGENT priorities
    const currentQueues = allQueues.filter(q => 
      q.status === QueueStatus.WAITING || q.status === QueueStatus.WITH_DOCTOR
    );
    
    const insights = {
      averageQueueLength: currentQueues.length,
      longestWaitingPatient: currentQueues.length > 0 ? Math.max(
        ...currentQueues.map(q => Math.floor((Date.now() - q.createdAt.getTime()) / (1000 * 60)))
      ) : 0,
      totalPatientsServedToday: allQueues.filter(q => q.status === QueueStatus.COMPLETED).length,
      totalPatientsSkippedToday: allQueues.filter(q => q.status === QueueStatus.SKIPPED).length,
      urgentPatientsWaiting: currentQueues.filter(q => 
        q.priorityLevel === PriorityLevel.URGENT && q.status === QueueStatus.WAITING
      ).length,
      normalPatientsWaiting: currentQueues.filter(q => 
        q.priorityLevel === PriorityLevel.NORMAL && q.status === QueueStatus.WAITING
      ).length
    };

    res.status(200).json({
      success: true,
      data: {
        totalQueues,
        statusStats,
        priorityStats,
        doctorStats: doctorStatsWithNames,
        waitTimeStats,
        insights
      },
      message: 'Queue statistics retrieved successfully'
    });
  } catch (error) {
    console.error('Get queue statistics error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve queue statistics'
    });
  }
};
