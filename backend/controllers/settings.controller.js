import prisma from '../configs/prisma.config.js';
import { DEFAULT_WHATSAPP_NUMBER, parseWhatsappBody } from '../validations/data.validation.js';

export const WHATSAPP_SETTING_KEY = 'whatsapp_number';

export async function readWhatsappNumber() {
  try {
    const row = await prisma.appSetting.findUnique({
      where: { key: WHATSAPP_SETTING_KEY }
    });
    return row && row.value ? row.value : DEFAULT_WHATSAPP_NUMBER;
  } catch {
    return DEFAULT_WHATSAPP_NUMBER;
  }
}

export const getWhatsappSetting = async (req, res, next) => {
  try {
    const whatsapp_number = await readWhatsappNumber();
    res.status(200).json({ status: 'success', data: { whatsapp_number } });
  } catch (error) {
    next(error);
  }
};

export const updateWhatsappSetting = async (req, res, next) => {
  try {
    const { whatsapp_number } = parseWhatsappBody(req.body);
    const saved = await prisma.appSetting.upsert({
      where: { key: WHATSAPP_SETTING_KEY },
      update: { value: whatsapp_number },
      create: { key: WHATSAPP_SETTING_KEY, value: whatsapp_number }
    });
    res.status(200).json({ status: 'success', data: { whatsapp_number: saved.value } });
  } catch (error) {
    next(error);
  }
};
