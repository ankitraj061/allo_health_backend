// controllers/patientController.ts
import { Request, Response } from 'express';
import { PrismaClient, DiseaseType } from '@prisma/client';
import { AuthRequest } from '../middleware/authMiddleware.js';
import { Prisma } from '@prisma/client';

const prisma = new PrismaClient();

// ------------------- GET ALL PATIENTS -------------------
export const getAllPatients = async (req: AuthRequest, res: Response) => {
  try {
    const { 
      page = 1, 
      limit = 50, 
      search, 
      gender, 
      diseaseType, 
      sortBy = 'name', 
      sortOrder = 'asc' 
    } = req.query;

    const skip = (Number(page) - 1) * Number(limit);
    const take = Number(limit);

    // Build where clause for filtering
    const where: any = {};

    if (search) {
      where.OR = [
        { name: { contains: search as string, mode: 'insensitive' } },
        { phone: { contains: search as string } }
      ];
    }

    if (gender) {
      where.gender = gender as string;
    }

    if (diseaseType) {
      where.diseaseType = diseaseType as DiseaseType;
    }

    // Build orderBy clause
    const orderBy: any = {};
    orderBy[sortBy as string] = sortOrder as string;

    const [patients, totalCount] = await Promise.all([
      prisma.patient.findMany({
        where,
        include: {
          appointments: {
            include: {
              doctor: {
                select: { id: true, name: true, specialization: true }
              }
            },
            orderBy: { dateTime: 'desc' },
            take: 5
          },
          queues: {
            where: {
              status: { in: ['WAITING', 'WITH_DOCTOR'] }
            },
            include: {
              doctor: {
                select: { id: true, name: true }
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
        skip,
        take,
        orderBy
      }),
      prisma.patient.count({ where })
    ]);

    res.status(200).json({
      success: true,
      data: patients,
      pagination: {
        currentPage: Number(page),
        totalPages: Math.ceil(totalCount / take),
        totalCount,
        hasNext: skip + take < totalCount,
        hasPrev: Number(page) > 1
      },
      message: 'Patients retrieved successfully'
    });
  } catch (error) {
    console.error('Get patients error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve patients'
    });
  }
};

// ------------------- GET PATIENT BY ID -------------------
export const getPatientById = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const patientId = parseInt(id);

    if (isNaN(patientId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid patient ID'
      });
    }

    const patient = await prisma.patient.findUnique({
      where: { id: patientId },
      include: {
        appointments: {
          include: {
            doctor: {
              select: { id: true, name: true, specialization: true, location: true }
            }
          },
          orderBy: { dateTime: 'desc' }
        },
        queues: {
          include: {
            doctor: {
              select: { id: true, name: true, specialization: true }
            },
            appointment: {
              select: { id: true, dateTime: true }
            }
          },
          orderBy: { createdAt: 'desc' }
        },
        _count: {
          select: {
            appointments: true,
            queues: true
          }
        }
      }
    });

    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient not found'
      });
    }

    res.status(200).json({
      success: true,
      data: patient,
      message: 'Patient retrieved successfully'
    });
  } catch (error) {
    console.error('Get patient error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve patient'
    });
  }
};

// ------------------- CREATE NEW PATIENT -------------------
export const createPatient = async (req: AuthRequest, res: Response) => {
  try {
    const { name, age, gender, phone, diseaseType } = req.body;

    // Validation
    if (!name || !age || !gender || !phone || !diseaseType) {
      return res.status(400).json({
        success: false,
        message: 'Name, age, gender, phone, and disease type are required'
      });
    }

    // Validate age
    if (age < 0 || age > 150) {
      return res.status(400).json({
        success: false,
        message: 'Age must be between 0 and 150'
      });
    }

    // Validate gender
    const validGenders = ['Male', 'Female', 'Other'];
    if (!validGenders.includes(gender)) {
      return res.status(400).json({
        success: false,
        message: 'Gender must be Male, Female, or Other'
      });
    }

    // Validate disease type
    if (!Object.values(DiseaseType).includes(diseaseType)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid disease type'
      });
    }

    // Check if patient with same phone already exists
    const existingPatient = await prisma.patient.findFirst({
      where: { phone }
    });

    if (existingPatient) {
      return res.status(409).json({
        success: false,
        message: 'Patient with this phone number already exists',
        existingPatient: {
          id: existingPatient.id,
          name: existingPatient.name,
          phone: existingPatient.phone
        }
      });
    }

    const newPatient = await prisma.patient.create({
      data: {
        name: name.trim(),
        age: parseInt(age),
        gender,
        phone: phone.trim(),
        diseaseType
      },
      include: {
        _count: {
          select: {
            appointments: true,
            queues: true
          }
        }
      }
    });

    res.status(201).json({
      success: true,
      data: newPatient,
      message: 'Patient created successfully'
    });
  } catch (error) {
    console.error('Create patient error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create patient'
    });
  }
};

// ------------------- UPDATE PATIENT -------------------
export const updatePatient = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { name, age, gender, phone, diseaseType } = req.body;
    const patientId = parseInt(id);

    if (isNaN(patientId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid patient ID'
      });
    }

    // Check if patient exists
    const existingPatient = await prisma.patient.findUnique({
      where: { id: patientId }
    });

    if (!existingPatient) {
      return res.status(404).json({
        success: false,
        message: 'Patient not found'
      });
    }

    // Validate age if provided
    if (age !== undefined && (age < 0 || age > 150)) {
      return res.status(400).json({
        success: false,
        message: 'Age must be between 0 and 150'
      });
    }

    // Validate gender if provided
    if (gender) {
      const validGenders = ['Male', 'Female', 'Other'];
      if (!validGenders.includes(gender)) {
        return res.status(400).json({
          success: false,
          message: 'Gender must be Male, Female, or Other'
        });
      }
    }

    // Validate disease type if provided
    if (diseaseType && !Object.values(DiseaseType).includes(diseaseType)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid disease type'
      });
    }

    // Check if phone number is being changed and if it already exists
    if (phone && phone !== existingPatient.phone) {
      const phoneExists = await prisma.patient.findFirst({
        where: {
          phone,
          id: { not: patientId }
        }
      });

      if (phoneExists) {
        return res.status(409).json({
          success: false,
          message: 'Phone number already exists for another patient'
        });
      }
    }

    const updateData: any = {};
    if (name !== undefined) updateData.name = name.trim();
    if (age !== undefined) updateData.age = parseInt(age);
    if (gender !== undefined) updateData.gender = gender;
    if (phone !== undefined) updateData.phone = phone.trim();
    if (diseaseType !== undefined) updateData.diseaseType = diseaseType;

    const updatedPatient = await prisma.patient.update({
      where: { id: patientId },
      data: updateData,
      include: {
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
      data: updatedPatient,
      message: 'Patient updated successfully'
    });
  } catch (error) {
    console.error('Update patient error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update patient'
    });
  }
};

// ------------------- DELETE PATIENT -------------------
export const deletePatient = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const patientId = parseInt(id);

    if (isNaN(patientId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid patient ID'
      });
    }

    // Check if patient exists
    const existingPatient = await prisma.patient.findUnique({
      where: { id: patientId },
      include: {
        _count: {
          select: {
            appointments: true,
            queues: true
          }
        }
      }
    });

    if (!existingPatient) {
      return res.status(404).json({
        success: false,
        message: 'Patient not found'
      });
    }

    // Check for active appointments or queue entries
    if (existingPatient._count.appointments > 0) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete patient with existing appointments. Cancel appointments first.'
      });
    }

    if (existingPatient._count.queues > 0) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete patient currently in queue. Remove from queue first.'
      });
    }

    await prisma.patient.delete({
      where: { id: patientId }
    });

    res.status(200).json({
      success: true,
      message: 'Patient deleted successfully'
    });
  } catch (error) {
    console.error('Delete patient error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete patient'
    });
  }
};

// ------------------- SEARCH PATIENTS -------------------
export const searchPatients = async (req: AuthRequest, res: Response) => {
  try {
    const { query, limit = 10 } = req.query;

    if (!query || (query as string).length < 2) {
      return res.status(400).json({
        success: false,
        message: 'Search query must be at least 2 characters long'
      });
    }

    const patients = await prisma.patient.findMany({
      where: {
        OR: [
          { name: { contains: query as string, mode: 'insensitive' } },
          { phone: { contains: query as string } },
          { id: isNaN(Number(query)) ? undefined : Number(query) }
        ].filter(Boolean) as Prisma.PatientWhereInput[] | undefined
      },
      include: {
        appointments: {
          where: {
            dateTime: { gte: new Date() }
          },
          include: {
            doctor: {
              select: { name: true, specialization: true }
            }
          },
          take: 3
        },
        queues: {
          where: {
            status: { in: ['WAITING', 'WITH_DOCTOR'] }
          },
          include: {
            doctor: {
              select: { name: true }
            }
          }
        }
      },
      take: Number(limit),
      orderBy: { name: 'asc' }
    });

    res.status(200).json({
      success: true,
      data: patients,
      count: patients.length,
      message: 'Patients search completed'
    });
  } catch (error) {
    console.error('Search patients error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to search patients'
    });
  }
};

// ------------------- GET PATIENTS BY DISEASE TYPE -------------------
export const getPatientsByDiseaseType = async (req: AuthRequest, res: Response) => {
  try {
    const { diseaseType } = req.params;

    if (!Object.values(DiseaseType).includes(diseaseType as DiseaseType)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid disease type'
      });
    }

    const patients = await prisma.patient.findMany({
      where: { diseaseType: diseaseType as DiseaseType },
      include: {
        appointments: {
          where: {
            dateTime: { gte: new Date() }
          },
          take: 3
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
      data: patients,
      count: patients.length,
      message: `Patients with disease type ${diseaseType} retrieved successfully`
    });
  } catch (error) {
    console.error('Get patients by disease type error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve patients'
    });
  }
};

// ------------------- GET PATIENT STATISTICS -------------------
export const getPatientStatistics = async (req: AuthRequest, res: Response) => {
  try {
    const [
      totalPatients,
      genderStats,
      diseaseTypeStats,
      ageGroups,
      recentPatients
    ] = await Promise.all([
      prisma.patient.count(),
      
      prisma.patient.groupBy({
        by: ['gender'],
        _count: { gender: true }
      }),
      
      prisma.patient.groupBy({
        by: ['diseaseType'],
        _count: { diseaseType: true },
        orderBy: { _count: { diseaseType: 'desc' } }
      }),
      
      prisma.$queryRaw`
        SELECT 
          CASE 
            WHEN age < 18 THEN 'Child (0-17)'
            WHEN age < 35 THEN 'Young Adult (18-34)'
            WHEN age < 55 THEN 'Middle Age (35-54)'
            WHEN age < 75 THEN 'Senior (55-74)'
            ELSE 'Elderly (75+)'
          END as ageGroup,
          COUNT(*) as count
        FROM Patient 
        GROUP BY 
          CASE 
            WHEN age < 18 THEN 'Child (0-17)'
            WHEN age < 35 THEN 'Young Adult (18-34)'
            WHEN age < 55 THEN 'Middle Age (35-54)'
            WHEN age < 75 THEN 'Senior (55-74)'
            ELSE 'Elderly (75+)'
          END
        ORDER BY count DESC
      `,
      
      prisma.patient.findMany({
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: {
          id: true,
          name: true,
          age: true,
          gender: true,
          diseaseType: true,
          createdAt: true
        }
      })
    ]);

    res.status(200).json({
      success: true,
      data: {
        totalPatients,
        genderStats,
        diseaseTypeStats,
        ageGroups,
        recentPatients
      },
      message: 'Patient statistics retrieved successfully'
    });
  } catch (error) {
    console.error('Get patient statistics error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve patient statistics'
    });
  }
};
