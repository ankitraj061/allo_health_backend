import { Response } from 'express';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { AuthRequest, logoutToken } from '../middleware/authMiddleware.js';

const prisma = new PrismaClient();
const SECRET_KEY = process.env.JWT_SECRET || 'your_secret_key';

// --- Login ---
export const login = async (req: AuthRequest, res: Response) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res.status(400).json({ message: 'Username and password required' });

  const user = await prisma.frontDeskStaff.findUnique({ where: { username } });
  if (!user) return res.status(401).json({ message: 'Invalid credentials' });

  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) return res.status(401).json({ message: 'Invalid credentials' });

  const token = jwt.sign({ userId: user.id }, SECRET_KEY, { expiresIn: '8h' });

  // Set cookie with JWT token
  res.cookie('token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 8 * 60 * 60 * 1000, // 8 hours
    path: '/'
  });

  res.json({ 
    success: true,
    token, 
    user: { id: user.id, name: user.name, username: user.username },
    message: 'Login successful'
  });
};

// --- Logout ---
export const logout = async (req: AuthRequest, res: Response) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader?.split(' ')[1] || req.cookies.token;
  
  if (!token) return res.status(400).json({ message: 'No token provided' });

  logoutToken(token);

  // Clear the cookie
  res.clearCookie('token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/'
  });

  res.json({ 
    success: true,
    message: 'Logged out successfully' 
  });
};

// --- Check Auth ---
export const checkLoggedIn = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  
  // Set/refresh cookie during auth check
  if (user) {
    const token = jwt.sign({ userId: user.id }, SECRET_KEY, { expiresIn: '8h' });
    
    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 8 * 60 * 60 * 1000, // 8 hours
      path: '/'
    });
  }

  res.json({ 
    success: true,
    user: { id: user?.id, name: user?.name, username: user?.username },
    message: 'User is authenticated'
  });
};
