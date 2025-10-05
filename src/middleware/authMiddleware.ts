import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { PrismaClient, FrontDeskStaff } from '@prisma/client';

const prisma = new PrismaClient();
const SECRET_KEY = process.env.JWT_SECRET || 'your_secret_key';

// Simple in-memory token blacklist (Consider Redis for production)
const tokenBlacklist = new Set<string>();

// Extend Express Request to include user
export interface AuthRequest extends Request {
  user?: FrontDeskStaff;
}

// Middleware to check JWT
export const checkAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Support both cookie and Authorization header
    const { token } = req.cookies;
    const authHeader = req.headers['authorization'];
    const bearerToken = authHeader?.split(' ')[1];
    
    const finalToken = token || bearerToken;

    if (!finalToken) {
      return res.status(401).json({ 
        success: false, 
        message: 'No token provided' 
      });
    }

    // Check if token is blacklisted
    if (tokenBlacklist.has(finalToken)) {
      return res.status(401).json({ 
        success: false, 
        message: 'Token expired. Please login again.' 
      });
    }

    // Verify and decode token
    const decoded = jwt.verify(finalToken, SECRET_KEY) as { userId: number };
    
    // Find user in database
    const user = await prisma.frontDeskStaff.findUnique({
      where: { id: decoded.userId },
    });
    
    if (!user) {
      return res.status(401).json({ 
        success: false, 
        message: 'User not found' 
      });
    }

    // Attach user to request
    req.user = user;
    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    return res.status(401).json({ 
      success: false, 
      message: 'Invalid token' 
    });
  }
};

// Function to logout (expire token)
export const logoutToken = (token: string) => {
  tokenBlacklist.add(token);
  
  // Optional: Clean up expired tokens periodically
  // This prevents memory bloat in production
  if (tokenBlacklist.size > 1000) {
    cleanupExpiredTokens();
  }
};

// Optional: Cleanup function for expired tokens
const cleanupExpiredTokens = () => {
  // In a real application, you'd want to check token expiration
  // For now, we'll just limit the size
  if (tokenBlacklist.size > 500) {
    const tokensArray = Array.from(tokenBlacklist);
    // Remove oldest 200 tokens (simple cleanup strategy)
    tokensArray.slice(0, 200).forEach(token => {
      tokenBlacklist.delete(token);
    });
  }
};
