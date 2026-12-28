import { body } from 'express-validator';

export const loginValidation = [
  body('username').notEmpty().withMessage('Username wajib diisi'),
  body('password').notEmpty().withMessage('Password wajib diisi')
];
