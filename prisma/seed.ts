import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
import bcrypt from 'bcryptjs';

const passw="Ankit@12"
const hassedPassword = bcrypt.hashSync(passw, 10);



async function main() {
  // --- Create Doctors ---
  const doctor1 = await prisma.doctor.create({
    data: {
      name: 'Dr. John Smith',
      specialization: 'GENERAL',
      gender: 'Male',
      location: 'Clinic A',
      timePerPatient: 15,
      workingDays: {
        create: [
          { dayOfWeek: 'Mon', startTime: '09:00', endTime: '17:00', breakStart: '13:00', breakEnd: '14:00' },
          { dayOfWeek: 'Tue', startTime: '09:00', endTime: '17:00', breakStart: '13:00', breakEnd: '14:00' },
          { dayOfWeek: 'Wed', startTime: '09:00', endTime: '17:00', breakStart: '13:00', breakEnd: '14:00' }
        ]
      }
    }
  });

  const doctor2 = await prisma.doctor.create({
    data: {
      name: 'Dr. Alice Brown',
      specialization: 'PEDIATRICS',
      gender: 'Female',
      location: 'Clinic B',
      timePerPatient: 15,
      workingDays: {
        create: [
          { dayOfWeek: 'Mon', startTime: '10:00', endTime: '18:00', breakStart: '14:00', breakEnd: '15:00' },
          { dayOfWeek: 'Thu', startTime: '10:00', endTime: '18:00', breakStart: '14:00', breakEnd: '15:00' },
          { dayOfWeek: 'Fri', startTime: '10:00', endTime: '18:00', breakStart: '14:00', breakEnd: '15:00' }
        ]
      }
    }
  });

  // --- Create Patients ---
  const patient1 = await prisma.patient.create({
    data: {
      name: 'Anuj Kumar',
      age: 25,
      gender: 'Male',
      phone: '9876543210',
      diseaseType: 'GENERAL'
    }
  });

  const patient2 = await prisma.patient.create({
    data: {
      name: 'Priya Sharma',
      age: 30,
      gender: 'Female',
      phone: '9123456780',
      diseaseType: 'PEDIATRICS'
    }
  });

  // --- Add Leaves ---
  await prisma.doctorLeave.create({
    data: {
      doctorId: doctor1.id,
      leaveDate: new Date('2025-10-10'),
      reason: 'Personal'
    }
  });

  // --- Create Appointments ---
  const appointment1 = await prisma.appointment.create({
    data: {
      doctorId: doctor1.id,
      patientId: patient1.id,
      dateTime: new Date('2025-10-05T10:00:00'),
      status: 'BOOKED'
    }
  });

  const appointment2 = await prisma.appointment.create({
    data: {
      doctorId: doctor2.id,
      patientId: patient2.id,
      dateTime: new Date('2025-10-06T11:00:00'),
      status: 'BOOKED'
    }
  });

  // --- Create Queue ---
  await prisma.queue.create({
    data: {
      doctorId: doctor1.id,
      patientId: patient1.id,
      appointmentId: appointment1.id,
      status: 'WAITING',
      priorityLevel: 'NORMAL'
    }
  });

  await prisma.queue.create({
    data: {
      doctorId: doctor2.id,
      patientId: patient2.id,
      appointmentId: appointment2.id,
      status: 'WAITING',
      priorityLevel: 'URGENT'
    }
  });

  // --- Create Front Desk Staff ---
  await prisma.frontDeskStaff.create({
    data: {
      name: 'Ankit',
      username: 'ankit',
      password: hassedPassword // In production, hash passwords!
    }
  });

  console.log('✅ Seed data inserted successfully!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
