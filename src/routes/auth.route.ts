
import { Router } from "express";
import { login,logout,checkLoggedIn } from "../controllers/auth.controller.js";
import { checkAuth } from '../middleware/authMiddleware.js';


const authRouter = Router();


authRouter.post("/login", login);
authRouter.post("/logout", checkAuth, logout);
authRouter.get("/check", checkAuth, checkLoggedIn);


export default authRouter;
