import prisma from '../configs/prisma.config.js';
import { parsePaketBody, parseIdParam } from '../validations/data.validation.js';

export const getPaket = async (req, res, next) => {
  try {
    const paket = await prisma.paket.findMany({ orderBy: { id_paket: 'asc' } });
    res.status(200).json({ status: 'success', data: paket });
  } catch (error) {
    next(error);
  }
};

export const getPaketById = async (req, res, next) => {
  try {
    const id = parseIdParam(req.params.id);
    const paket = await prisma.paket.findUnique({ where: { id_paket: id } });
    if (!paket) return res.status(404).json({ status: 'error', message: 'Paket tidak ditemukan' });
    res.status(200).json({ status: 'success', data: paket });
  } catch (error) {
    next(error);
  }
};

export const createPaket = async (req, res, next) => {
  try {
    const data = parsePaketBody(req.body);
    const paket = await prisma.paket.create({ data });
    res.status(201).json({ status: 'success', data: paket });
  } catch (error) {
    next(error);
  }
};

export const updatePaket = async (req, res, next) => {
  try {
    const id = parseIdParam(req.params.id);
    const data = parsePaketBody(req.body, { partial: true });
    const paket = await prisma.paket.update({
      where: { id_paket: id },
      data
    });
    res.status(200).json({ status: 'success', data: paket });
  } catch (error) {
    next(error);
  }
};

export const deletePaket = async (req, res, next) => {
  try {
    const id = parseIdParam(req.params.id);
    await prisma.paket.delete({ where: { id_paket: id } });
    res.status(200).json({ status: 'success', message: 'Paket berhasil dihapus' });
  } catch (error) {
    next(error);
  }
};
