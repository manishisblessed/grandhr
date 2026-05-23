import jwt from 'jsonwebtoken';

export interface TokenPayload {
  userId: string;
  role: string;
  companyId?: string;
}

export const generateToken = (userId: string, role: string, companyId?: string): string => {
  const secret: string = process.env.JWT_SECRET || 'secret';
  
  const payload: TokenPayload = { userId, role };
  if (companyId) payload.companyId = companyId;

  return jwt.sign(
    payload,
    secret,
    {
      expiresIn: (process.env.JWT_EXPIRES_IN || '7d') as string,
    } as jwt.SignOptions
  );
};

export const verifyToken = (token: string): TokenPayload => {
  const secret: string = process.env.JWT_SECRET || 'secret';
  return jwt.verify(token, secret) as TokenPayload;
};

