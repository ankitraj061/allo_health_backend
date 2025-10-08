import express from "express";
import "dotenv/config";
import cors from 'cors'
import authRouter from "./routes/auth.route.js";
import cookieParser from "cookie-parser";
import doctorRoutes from "./routes/doctor.route.js";
import scheduleRoutes from "./routes/schedule.route.js";
import patientRoutes from "./routes/patient.route.js";
import patientUtilityRoutes from "./routes/patientUtility.route.js";
import appointmentRoutes from "./routes/appointment.route.js";
import appointmentUtilityRoutes from "./routes/appointmentUtility.route.js";
import queueRoutes from "./routes/queue.route.js";
import queueUtilityRoutes from "./routes/queueUtility.route.js";






const app = express()
const PORT = process.env.PORT || 4000;

app.use(cors({
  origin: [process.env.ORIGIN || 'https://localhost:3000', 'https://ankitraj.fun','https://www.ankitraj.fun'],
  credentials: true
}));

app.use(cookieParser());

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/api/auth',authRouter)
app.use('/api/doctors', doctorRoutes);
app.use('/api/schedules', scheduleRoutes);
app.use('/api/patients', patientRoutes);
app.use('/api/patients-utility', patientUtilityRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/appointments-utility', appointmentUtilityRoutes);
app.use('/api/queue', queueRoutes);
app.use('/api/queue-utility', queueUtilityRoutes);


app.listen(PORT,()=>{
    console.log(`Server running on http://localhost:${PORT}`);
});