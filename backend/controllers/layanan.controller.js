import prisma from '../configs/prisma.config.js';
import { parseLayananBody, parseIdParam } from '../validations/data.validation.js';

export const getLayanan = async (req, res, next) => {
  try {
    const layanan = await prisma.layanan.findMany({ orderBy: { id_layanan: 'asc' } });
    res.status(200).json({ status: 'success', data: layanan });
  } catch (error) {
    next(error);
  }
};

export const getLayananById = async (req, res, next) => {
  try {
    const id = parseIdParam(req.params.id);
    const layanan = await prisma.layanan.findUnique({ where: { id_layanan: id } });
    if (!layanan) return res.status(404).json({ status: 'error', message: 'Layanan tidak ditemukan' });
    res.status(200).json({ status: 'success', data: layanan });
  } catch (error) {
    next(error);
  }
};

export const createLayanan = async (req, res, next) => {
  try {
    const data = parseLayananBody(req.body);
    const layanan = await prisma.layanan.create({ data });
    res.status(201).json({ status: 'success', data: layanan });
  } catch (error) {
    next(error);
  }
};

export const updateLayanan = async (req, res, next) => {
  try {
    const id = parseIdParam(req.params.id);
    const data = parseLayananBody(req.body, { partial: true });
    const layanan = await prisma.layanan.update({
      where: { id_layanan: id },
      data
    });
    res.status(200).json({ status: 'success', data: layanan });
  } catch (error) {
    next(error);
  }
};

export const deleteLayanan = async (req, res, next) => {
  try {
    const id = parseIdParam(req.params.id);
    await prisma.layanan.delete({ where: { id_layanan: id } });
    res.status(200).json({ status: 'success', message: 'Layanan berhasil dihapus' });
  } catch (error) {
    next(error);
  }
};
